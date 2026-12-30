type D1Result = { meta?: { changes?: number }; results?: Array<Record<string, unknown>> };
type D1StatementLike = {
  run(): Promise<D1Result>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
};
type D1DatabaseLike = {
  // Comme D1 : une requête préparée s'exécute directement ou après bind().
  prepare(sql: string): D1StatementLike & { bind(...values: unknown[]): D1StatementLike };
};

type RuntimeEnv = { DB?: D1DatabaseLike; GROWTH_DB?: D1DatabaseLike };

function runtimeEnv(): RuntimeEnv {
  return ((globalThis as typeof globalThis & { __MSDN_CF_ENV__?: RuntimeEnv }).__MSDN_CF_ENV__ ?? {});
}

export function growthDb(): D1DatabaseLike {
  const db = runtimeEnv().DB ?? runtimeEnv().GROWTH_DB;
  if (!db) throw new Error("Base D1 Growth indisponible.");
  return db;
}

export async function ensureSchedulerSchema(): Promise<void> {
  const db = growthDb();
  await db.prepare(`CREATE TABLE IF NOT EXISTS scheduled_tasks (
    id TEXT PRIMARY KEY,
    task_type TEXT NOT NULL CHECK(task_type IN ('post','plan')),
    content TEXT NOT NULL,
    run_at INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending','processing','completed','failed')) DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    processing_at INTEGER,
    completed_at INTEGER,
    last_error TEXT
  )`).run();
  await db.prepare(`CREATE INDEX IF NOT EXISTS scheduled_tasks_due_idx ON scheduled_tasks(status, run_at)`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS scheduled_posts (
    id TEXT PRIMARY KEY, task_id TEXT NOT NULL UNIQUE, post_id TEXT NOT NULL, scheduled_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS publication_history (
    id TEXT PRIMARY KEY, task_id TEXT, post_id TEXT, task_type TEXT NOT NULL, status TEXT NOT NULL,
    error TEXT, published_at INTEGER, created_at INTEGER NOT NULL
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS automation_settings (
    key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL
  )`).run();
}

export async function enqueueD1Task(task: { id: string; type: "post" | "plan"; content: string; runAt: number }): Promise<void> {
  await ensureSchedulerSchema();
  const now = Date.now();
  const db = growthDb();
  await db.prepare(`INSERT INTO scheduled_tasks (id, task_type, content, run_at, status, attempts, created_at)
    VALUES (?, ?, ?, ?, 'pending', 0, ?)
    ON CONFLICT(id) DO UPDATE SET content=excluded.content, run_at=excluded.run_at,
      status=CASE WHEN scheduled_tasks.status='processing' THEN 'processing' ELSE 'pending' END,
      completed_at=NULL, processing_at=CASE WHEN scheduled_tasks.status='processing' THEN scheduled_tasks.processing_at ELSE NULL END,
      last_error=NULL`).bind(task.id, task.type, task.content, task.runAt, now).run();
  if (task.type === "post") {
    await db.prepare(`INSERT INTO scheduled_posts (id, task_id, post_id, scheduled_at, status, created_at)
      VALUES (?, ?, ?, ?, 'pending', ?) ON CONFLICT(task_id) DO UPDATE SET scheduled_at=excluded.scheduled_at, status='pending'`)
      .bind(task.id, task.id, task.content, task.runAt, now).run();
  }
}

export async function claimDueD1Tasks(now: number, limit: number): Promise<Array<{ id: string; task_type: "post" | "plan"; content: string; run_at: number; attempts: number }>> {
  await ensureSchedulerSchema();
  const db = growthDb();
  const rows = await db.prepare(`SELECT id, task_type, content, run_at, attempts FROM scheduled_tasks
    WHERE status='pending' AND run_at <= ? ORDER BY run_at ASC LIMIT ?`).bind(now, limit).all<{ id: string; task_type: "post" | "plan"; content: string; run_at: number; attempts: number }>();
  const claimed: Array<{ id: string; task_type: "post" | "plan"; content: string; run_at: number; attempts: number }> = [];
  for (const row of rows.results ?? []) {
    const result = await db.prepare(`UPDATE scheduled_tasks SET status='processing', processing_at=?, attempts=attempts+1
      WHERE id=? AND status='pending'`).bind(now, row.id).run();
    if ((result.meta?.changes ?? 0) === 1) claimed.push({ ...row, attempts: row.attempts + 1 });
  }
  return claimed;
}

export async function finishD1Task(id: string, status: "completed" | "failed", error = ""): Promise<void> {
  const now = Date.now();
  const db = growthDb();
  const task = await db.prepare("SELECT id, task_type, content FROM scheduled_tasks WHERE id = ?").bind(id)
    .first<{ id: string; task_type: "post" | "plan"; content: string }>();
  await db.prepare(`UPDATE scheduled_tasks SET status=?, completed_at=?, last_error=? WHERE id=? AND status='processing'`)
    .bind(status, now, error.slice(0, 500), id).run();
  if (task) {
    await db.prepare(`INSERT INTO publication_history (id, task_id, post_id, task_type, status, error, published_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(crypto.randomUUID(), id, task.task_type === "post" ? task.content : null, task.task_type, status, error.slice(0, 500), status === "completed" ? now : null, now).run();
    if (task.task_type === "post") {
      await db.prepare("UPDATE scheduled_posts SET status=?, scheduled_at=COALESCE(scheduled_at, ?) WHERE task_id=?")
        .bind(status, now, id).run();
    }
  }
}

export async function retryD1Task(id: string, error: string, nextRunAt: number, maxAttempts = 3): Promise<boolean> {
  const db = growthDb();
  const task = await db.prepare("SELECT attempts, task_type, content FROM scheduled_tasks WHERE id=? AND status='processing'")
    .bind(id).first<{ attempts: number; task_type: "post" | "plan"; content: string }>();
  if (!task) return false;
  const now = Date.now();
  const retry = task.attempts < maxAttempts;
  await db.prepare(`UPDATE scheduled_tasks SET status=?, run_at=?, processing_at=NULL, completed_at=?, last_error=? WHERE id=? AND status='processing'`)
    .bind(retry ? "pending" : "failed", retry ? nextRunAt : now, retry ? null : now, error.slice(0, 500), id).run();
  await db.prepare(`INSERT INTO publication_history (id, task_id, post_id, task_type, status, error, published_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`)
    .bind(crypto.randomUUID(), id, task.task_type === "post" ? task.content : null, task.task_type, retry ? "retrying" : "failed", error.slice(0, 500), now).run();
  return retry;
}

export async function recordCronRun(): Promise<void> {
  const now = Date.now();
  await growthDb().prepare(`INSERT INTO automation_settings (key, value, updated_at) VALUES ('last_cron_at', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`).bind(String(now), now).run();
}

export async function schedulerSnapshot(): Promise<{ pending: number; processing: number; completed: number; failed: number; lastRunAt: number | null }> {
  await ensureSchedulerSchema();
  const db = growthDb();
  const rows = await db.prepare("SELECT status, COUNT(*) AS total FROM scheduled_tasks GROUP BY status").all<{ status: string; total: number }>();
  const counts = new Map((rows.results ?? []).map((row) => [row.status, Number(row.total) || 0]));
  const last = await db.prepare("SELECT value FROM automation_settings WHERE key='last_cron_at'").first<{ value: string }>();
  return {
    pending: counts.get("pending") ?? 0,
    processing: counts.get("processing") ?? 0,
    completed: counts.get("completed") ?? 0,
    failed: counts.get("failed") ?? 0,
    lastRunAt: last?.value ? Number(last.value) || null : null,
  };
}
