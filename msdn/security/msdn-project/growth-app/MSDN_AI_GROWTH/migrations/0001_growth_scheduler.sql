-- File d'attente MSDN Growth Engine — Cloudflare D1.
-- Migration non destructive : IF NOT EXISTS conserve les enregistrements présents.
CREATE TABLE IF NOT EXISTS scheduled_tasks (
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
);
CREATE INDEX IF NOT EXISTS scheduled_tasks_due_idx ON scheduled_tasks(status, run_at);
CREATE TABLE IF NOT EXISTS scheduled_posts (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL UNIQUE,
  post_id TEXT NOT NULL,
  scheduled_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS publication_history (
  id TEXT PRIMARY KEY,
  task_id TEXT,
  post_id TEXT,
  task_type TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  published_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS automation_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
