import type { D1DatabaseLike } from "./env.server";
import columnsByTable from "./table-columns.generated.json";

const TABLES = columnsByTable as Record<string, string[]>;
const JSON_COLS = new Set([
  "extra",
  "pricing",
  "capabilities",
  "meta",
  "state",
  "pending",
  "usage",
  "data",
  "value",
  "limits",
  "auth_config",
  "params_schema",
  "permissions",
]);
const BOOL_COLS = new Set([
  "enabled",
  "is_default",
  "is_free",
  "free_only",
  "provider_failover_enabled",
  "reduce_motion",
  "is_builtin",
  "is_shared",
  "memory_enabled",
  "archived",
  "email_verified",
  "requires_confirmation",
  "available",
]);
const ARRAY_COLS = new Set([
  "capabilities",
  "required_tools",
  "allowed_domains",
  "fallback_model_ids",
  "tools",
]);
const OWNER_TABLES = new Set([
  "user_settings",
  "provider_connections",
  "provider_models",
  "runners",
  "projects",
  "project_files",
  "project_file_versions",
  "skill_versions",
  "agents",
  "agent_skills",
  "agent_connectors",
  "conversations",
  "messages",
  "tasks",
  "task_steps",
  "task_logs",
  "usage_events",
  "audit_logs",
  "reports",
]);
const ADMIN_WRITE = new Set(["plans", "platform_settings", "user_roles", "subscriptions"]);
// Écriture réservée au code serveur de confiance (facturation / consommation / journal).
const SERVER_ONLY_WRITE = new Set<string>([]);
// Le journal d'audit peut être alimenté par le client, jamais modifié ni effacé.
const APPEND_ONLY = new Set(["audit_logs", "usage_events"]);
const NO_CLIENT = new Set([
  "users",
  "secrets_vault",
  "sessions",
  "password_resets",
  "oauth_states",
  "auth_attempts",
  "storage_objects",
  "storage_links",
]);

function uid(): string {
  return crypto.randomUUID();
}
/** SQLite stocke l'heure par défaut sous la forme « AAAA-MM-JJ HH:MM:SS » (UTC, sans fuseau) : on la renvoie en ISO 8601 pour que le navigateur la lise comme de l'UTC. */
const SQLITE_TS = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const isTimeColumn = (column: string): boolean => column.endsWith("_at");
function parseValue(column: string, value: unknown): unknown {
  if (value == null) return value;
  // D1 renvoie 0/1 pour les colonnes INTEGER : on rend de vrais booléens (les comparaisons `=== true` du code en dépendent).
  if (BOOL_COLS.has(column)) {
    if (typeof value === "number" || typeof value === "bigint") return Number(value) !== 0;
    if (typeof value === "string") return value === "1" || value.toLowerCase() === "true";
    return value;
  }
  if (typeof value !== "string") return value;
  if (JSON_COLS.has(column) || ARRAY_COLS.has(column)) {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
  if (isTimeColumn(column) && SQLITE_TS.test(value)) return `${value.replace(" ", "T")}Z`;
  return value;
}
function encodeValue(column: string, value: unknown): unknown {
  if (value === undefined) return null;
  if (value === null) return null;
  if (BOOL_COLS.has(column)) return value ? 1 : 0;
  if (JSON_COLS.has(column) || ARRAY_COLS.has(column))
    return typeof value === "string" ? value : JSON.stringify(value);
  if (typeof value === "object") return JSON.stringify(value);
  return value;
}
function decodeRow(row: Record<string, unknown> | null): any {
  if (!row) return row;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[k] = parseValue(k, v);
  return out;
}
function checkedTable(table: string): string {
  if (!Object.prototype.hasOwnProperty.call(TABLES, table)) throw new Error("Table inconnue.");
  return `"${table}"`;
}
function checkedColumn(table: string, col: string): string {
  const clean = col.trim().replace(/^\w+\./, "");
  if (clean === "*" || clean === "count") return clean;
  if (!TABLES[table]?.includes(clean)) throw new Error(`Colonne invalide : ${clean}`);
  return `"${clean}"`;
}

type Filter = { col: string; op: string; value: unknown };
type Ordering = { col: string; ascending: boolean };

class QueryBuilder<T = any[]> implements PromiseLike<{
  data: T;
  error: { message: string } | null;
  count: number | null;
}> {
  private op: "select" | "insert" | "upsert" | "update" | "delete" = "select";
  private cols = "*";
  private filters: Filter[] = [];
  private orders: Ordering[] = [];
  private limitN: number | null = null;
  private offsetN = 0;
  private values: any[] = [];
  private conflict = "id";
  private returning = false;
  private head = false;
  private countMode: string | null = null;
  constructor(
    private table: string,
    private ctx: ClientContext,
  ) {
    checkedTable(table);
  }
  select(columns = "*", options?: { count?: string; head?: boolean }): this {
    this.cols = columns;
    this.returning = this.op !== "select";
    this.countMode = options?.count ?? null;
    this.head = !!options?.head;
    return this;
  }
  insert(values: any | any[]): this {
    this.op = "insert";
    this.values = Array.isArray(values) ? values : [values];
    return this;
  }
  upsert(values: any | any[], options?: { onConflict?: string }): this {
    this.op = "upsert";
    this.values = Array.isArray(values) ? values : [values];
    this.conflict = options?.onConflict ?? "id";
    return this;
  }
  update(values: any): this {
    this.op = "update";
    this.values = [values];
    return this;
  }
  delete(): this {
    this.op = "delete";
    return this;
  }
  eq(col: string, value: unknown): this {
    return this.add(col, "=", value);
  }
  neq(col: string, value: unknown): this {
    return this.add(col, "!=", value);
  }
  gt(col: string, value: unknown): this {
    return this.add(col, ">", value);
  }
  gte(col: string, value: unknown): this {
    return this.add(col, ">=", value);
  }
  lt(col: string, value: unknown): this {
    return this.add(col, "<", value);
  }
  lte(col: string, value: unknown): this {
    return this.add(col, "<=", value);
  }
  like(col: string, value: unknown): this {
    return this.add(col, "LIKE", value);
  }
  ilike(col: string, value: unknown): this {
    return this.add(col, "ILIKE", value);
  }
  is(col: string, value: unknown): this {
    return this.add(col, "IS", value);
  }
  not(col: string, op: string, value: unknown): this {
    return this.add(col, `NOT_${op.toUpperCase()}`, value);
  }
  in(col: string, values: unknown[]): this {
    return this.add(col, "IN", values);
  }
  contains(col: string, values: unknown): this {
    return this.add(col, "CONTAINS", values);
  }
  order(col: string, options?: { ascending?: boolean }): this {
    this.orders.push({ col, ascending: options?.ascending ?? true });
    return this;
  }
  limit(n: number): this {
    this.limitN = Math.max(0, Math.min(50000, Math.floor(n)));
    return this;
  }
  range(from: number, to: number): this {
    this.offsetN = Math.max(0, from);
    this.limitN = Math.max(0, Math.min(50000, to - from + 1));
    return this;
  }
  single(): Promise<any> {
    return this.execute().then((r) => ({
      ...r,
      data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data,
    }));
  }
  maybeSingle(): Promise<any> {
    return this.single();
  }
  then<
    TResult1 = { data: T; error: { message: string } | null; count: number | null },
    TResult2 = never,
  >(
    onfulfilled?:
      | ((value: {
          data: T;
          error: { message: string } | null;
          count: number | null;
        }) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.execute().then(onfulfilled ?? undefined, onrejected ?? undefined);
  }
  private add(col: string, op: string, value: unknown): this {
    this.filters.push({ col, op, value });
    return this;
  }
  private async execute(): Promise<any> {
    try {
      const result = this.ctx.db ? await this.executeD1() : await this.executeRemote();
      return result;
    } catch (e) {
      const message = e instanceof Error ? e.message : "Erreur de base de données.";
      return { data: null, error: { message }, count: null };
    }
  }
  private async executeRemote(): Promise<any> {
    const response = await fetch("/api/db", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        table: this.table,
        op: this.op,
        cols: this.cols,
        filters: this.filters,
        orders: this.orders,
        limit: this.limitN,
        offset: this.offsetN,
        values: this.values,
        conflict: this.conflict,
        returning: this.returning,
        head: this.head,
        countMode: this.countMode,
      }),
    });
    const result = (await response
      .json()
      .catch(() => ({ error: "Réponse serveur invalide." }))) as { error?: string };
    if (!response.ok)
      return { data: null, error: { message: result.error ?? "Erreur serveur." }, count: null };
    return result;
  }
  private scope(filters: Filter[]): Filter[] {
    const userId = this.ctx.userId;
    const t = this.table;
    if (!userId) throw new Error("Non authentifié.");
    if (NO_CLIENT.has(t) && !this.ctx.trusted)
      throw new Error("Accès direct interdit à cette table.");
    if (ADMIN_WRITE.has(t) && this.op !== "select" && !this.ctx.isAdmin && !this.ctx.trusted)
      throw new Error("Droits administrateur requis.");
    if (SERVER_ONLY_WRITE.has(t) && this.op !== "select" && !this.ctx.trusted)
      throw new Error("Écriture réservée au serveur.");
    if (APPEND_ONLY.has(t) && (this.op === "update" || this.op === "delete") && !this.ctx.trusted)
      throw new Error("Journal en ajout seul.");
    if (t === "profiles")
      return this.ctx.isAdmin && this.op === "select"
        ? filters
        : [...filters, { col: "id", op: "=", value: userId }];
    if (t === "user_roles")
      return this.ctx.isAdmin ? filters : [...filters, { col: "user_id", op: "=", value: userId }];
    if (t === "subscriptions" || t === "msdn_links")
      return this.ctx.isAdmin ? filters : [...filters, { col: "user_id", op: "=", value: userId }];
    if (t === "plans" || t === "platform_settings") return filters;
    if (t === "skills")
      return this.op === "select"
        ? [...filters, { col: "__owner_or_builtin", op: "SPECIAL", value: userId }]
        : [...filters, { col: "user_id", op: "=", value: userId }];
    if (t === "connectors")
      return this.op === "select"
        ? [...filters, { col: "__owner_or_shared", op: "SPECIAL", value: userId }]
        : [...filters, { col: "user_id", op: "=", value: userId }];
    if (t === "connector_actions")
      return this.op === "select"
        ? [...filters, { col: "__owner_or_shared_action", op: "SPECIAL", value: userId }]
        : [...filters, { col: "user_id", op: "=", value: userId }];
    if (OWNER_TABLES.has(t) || TABLES[t]?.includes("user_id"))
      return this.ctx.isAdmin && this.op === "select"
        ? filters
        : [...filters, { col: "user_id", op: "=", value: userId }];
    return filters;
  }
  private async executeD1(): Promise<any> {
    const db = this.ctx.db!;
    const table = this.table;
    const quoted = checkedTable(table);
    const filters = this.scope(this.filters);
    const where: string[] = [];
    const binds: unknown[] = [];
    for (const f of filters) {
      if (f.op === "SPECIAL") {
        if (f.col === "__owner_or_builtin") {
          where.push("(user_id=? OR is_builtin=1)");
          binds.push(f.value);
        } else if (f.col === "__owner_or_shared") {
          where.push("(user_id=? OR is_shared=1)");
          binds.push(f.value);
        } else if (f.col === "__owner_or_shared_action") {
          where.push(
            "(user_id=? OR connector_id IN (SELECT id FROM connectors WHERE is_shared=1))",
          );
          binds.push(f.value);
        }
        continue;
      }
      const col = checkedColumn(table, f.col);
      if (f.op === "IN") {
        const list = Array.isArray(f.value) ? f.value : [];
        if (!list.length) {
          where.push("1=0");
          continue;
        }
        where.push(`${col} IN (${list.map(() => "?").join(",")})`);
        binds.push(...list.map((v) => encodeValue(f.col, v)));
        continue;
      }
      if (f.op === "CONTAINS") {
        const arr = Array.isArray(f.value) ? f.value : [f.value];
        where.push(
          `EXISTS (SELECT 1 FROM json_each(${col}) WHERE value IN (${arr.map(() => "?").join(",")}))`,
        );
        binds.push(...arr);
        continue;
      }
      if (f.op === "IS") {
        if (f.value === null) where.push(`${col} IS NULL`);
        else {
          where.push(`${col} = ?`);
          binds.push(encodeValue(f.col, f.value));
        }
        continue;
      }
      if (f.op === "NOT_IS") {
        if (f.value === null) where.push(`${col} IS NOT NULL`);
        else {
          where.push(`${col} != ?`);
          binds.push(encodeValue(f.col, f.value));
        }
        continue;
      }
      if (f.op === "NOT_LIKE") {
        where.push(`${col} NOT LIKE ?`);
        binds.push(f.value);
        continue;
      }
      if (f.op === "NOT_EQ") {
        where.push(`${col} != ?`);
        binds.push(encodeValue(f.col, f.value));
        continue;
      }
      if (f.op === "NOT_NEQ") {
        where.push(`${col} = ?`);
        binds.push(encodeValue(f.col, f.value));
        continue;
      }
      if (f.op === "NOT_IN") {
        const arr = Array.isArray(f.value) ? f.value : [];
        where.push(`${col} NOT IN (${arr.map(() => "?").join(",")})`);
        binds.push(...arr);
        continue;
      }
      if (f.op === "ILIKE") {
        where.push(`LOWER(${col}) LIKE LOWER(?)`);
        binds.push(f.value);
        continue;
      }
      if (
        isTimeColumn(f.col) &&
        ["=", "!=", ">", ">=", "<", "<="].includes(f.op) &&
        typeof f.value === "string"
      ) {
        where.push(`datetime(${col}) ${f.op} datetime(?)`);
        binds.push(f.value);
        continue;
      }
      where.push(`${col} ${f.op} ?`);
      binds.push(encodeValue(f.col, f.value));
    }
    if ((this.op === "update" || this.op === "delete") && where.length === 0)
      throw new Error("Modification sans filtre refusée.");
    const whereSql = where.length ? ` WHERE ${where.join(" AND ")}` : "";
    if (this.op === "select") {
      const head = this.head;
      const countRow = this.countMode
        ? await db
            .prepare(`SELECT COUNT(*) AS n FROM ${quoted}${whereSql}`)
            .bind(...binds)
            .first<any>()
        : null;
      if (head) return { data: [], error: null, count: Number(countRow?.n ?? 0) };
      const parsed = parseSelection(table, this.cols);
      const orderSql = this.orders
        .map((o) => {
          const c = checkedColumn(table, o.col);
          const dir = o.ascending ? "ASC" : "DESC";
          return isTimeColumn(o.col.replace(/^\w+\./, ""))
            ? `datetime(${c}) ${dir}, rowid ${dir}`
            : `${c} ${dir}`;
        })
        .join(", ");
      const query = `SELECT ${parsed.base} FROM ${quoted}${whereSql}${orderSql ? ` ORDER BY ${orderSql}` : ""}${this.limitN !== null ? ` LIMIT ${this.limitN}` : ""}${this.offsetN ? ` OFFSET ${this.offsetN}` : ""}`;
      const { results = [] } = await db
        .prepare(query)
        .bind(...binds)
        .all<any>();
      let data = results.map((r: any) => decodeRow(r));
      if (parsed.relation) data = await applyRelation(db, table, data, parsed.relation);
      data = data.map((r: any) => projectRow(r, parsed.fields));
      return { data, error: null, count: countRow ? Number(countRow.n) : null };
    }
    if (this.op === "insert" || this.op === "upsert") {
      const rows = this.values.map((row: any) => this.prepareOwnedRow(row));
      const ret: any[] = [];
      for (const row of rows) {
        await this.validateReferences(row);
        const keys = Object.keys(row);
        if (!keys.length) continue;
        const vals = keys.map((k) => encodeValue(k, row[k]));
        const conflictCols =
          this.op === "upsert"
            ? this.conflict.split(",").map((x) => checkedColumn(table, x.trim()))
            : [];
        const updateCols = keys.filter(
          (k) => !conflictCols.includes(`"${k}"`) && k !== "id" && k !== "user_id",
        );
        const conflictSql =
          this.op === "upsert"
            ? ` ON CONFLICT(${conflictCols.join(",")}) DO ${updateCols.length ? `UPDATE SET ${updateCols.map((k) => `${checkedColumn(table, k)}=excluded.${checkedColumn(table, k)}`).join(",")}` : "NOTHING"}`
            : "";
        const q = `INSERT INTO ${quoted}(${keys.map((k) => checkedColumn(table, k)).join(",")}) VALUES(${keys.map(() => "?").join(",")})${conflictSql} RETURNING *`;
        const { results = [] } = await db
          .prepare(q)
          .bind(...vals)
          .all<any>();
        if (results[0]) ret.push(decodeRow(results[0]));
      }
      return { data: this.returning ? ret : null, error: null, count: ret.length };
    }
    if (this.op === "update") {
      const row = { ...this.values[0] };
      if ("user_id" in row && row.user_id !== this.ctx.userId)
        throw new Error("Modification du propriétaire interdite.");
      if ("id" in row) throw new Error("Modification de l'identifiant interdite.");
      if (table === "connectors" && row.is_shared === true && !this.ctx.isAdmin)
        throw new Error("Le partage global des connecteurs est réservé à l'administrateur.");
      const keys = Object.keys(row);
      if (!keys.length) return { data: [], error: null, count: 0 };
      await this.validateReferences(row);
      const values = keys.map((k) => encodeValue(k, row[k]));
      const { results = [] } = await db
        .prepare(
          `UPDATE ${quoted} SET ${keys.map((k) => `${checkedColumn(table, k)}=?`).join(",")}${whereSql} RETURNING *`,
        )
        .bind(...values, ...binds)
        .all<any>();
      const data = results.map((r: any) => decodeRow(r));
      return { data: this.returning ? data : null, error: null, count: data.length };
    }
    if (this.op === "delete") {
      const { results = [] } = await db
        .prepare(`DELETE FROM ${quoted}${whereSql} RETURNING *`)
        .bind(...binds)
        .all<any>();
      const data = results.map((r: any) => decodeRow(r));
      return { data: this.returning ? data : null, error: null, count: data.length };
    }
    return { data: null, error: { message: "Opération non prise en charge." }, count: null };
  }
  private async validateReferences(row: Record<string, any>): Promise<void> {
    const uid = this.ctx.userId;
    const db = this.ctx.db;
    if (!uid || !db) return;
    const refs: Record<string, [string, string, string?][]> = {
      user_roles: [["user_id", "users"]],
      subscriptions: [["plan_id", "plans"]],
      provider_models: [["connection_id", "provider_connections"]],
      project_files: [["project_id", "projects"]],
      project_file_versions: [["file_id", "project_files"]],
      skill_versions: [["skill_id", "skills"]],
      connector_actions: [["connector_id", "connectors"]],
      agents: [
        ["primary_model_id", "provider_models"],
        ["runner_id", "runners"],
        ["project_id", "projects"],
      ],
      agent_skills: [
        ["agent_id", "agents"],
        ["skill_id", "skills"],
      ],
      agent_connectors: [
        ["agent_id", "agents"],
        ["connector_id", "connectors"],
      ],
      conversations: [
        ["agent_id", "agents"],
        ["project_id", "projects"],
      ],
      messages: [["conversation_id", "conversations"]],
      tasks: [
        ["conversation_id", "conversations"],
        ["agent_id", "agents"],
      ],
      task_steps: [["task_id", "tasks"]],
      task_logs: [["task_id", "tasks"]],
    };
    for (const [field, parent] of refs[this.table] ?? []) {
      const id = row[field];
      if (id == null) continue;
      const parentCols = TABLES[parent] ?? [];
      let where = "id=?";
      const binds: any[] = [id];
      if (parentCols.includes("user_id")) {
        where += " AND (user_id=?";
        binds.push(uid);
        if (parent === "skills" && this.table === "agent_skills") where += " OR is_builtin=1";
        if (parent === "connectors" && this.table === "agent_connectors")
          where += " OR is_shared=1";
        where += ")";
      }
      const found = await db
        .prepare(`SELECT id FROM "${parent}" WHERE ${where} LIMIT 1`)
        .bind(...binds)
        .first<any>();
      if (!found) throw new Error(`Référence ${field} invalide ou appartenant à un autre compte.`);
    }
  }
  private prepareOwnedRow(input: any): Record<string, any> {
    const row = { ...input };
    const t = this.table;
    const userId = this.ctx.userId;
    if (!userId) throw new Error("Non authentifié.");
    if (NO_CLIENT.has(t) && !this.ctx.trusted) throw new Error("Insertion interdite.");
    if (ADMIN_WRITE.has(t) && !this.ctx.isAdmin && !this.ctx.trusted)
      throw new Error("Droits administrateur requis.");
    if (SERVER_ONLY_WRITE.has(t) && !this.ctx.trusted)
      throw new Error("Écriture réservée au serveur.");
    if (t === "profiles") {
      row.id = userId;
    } else if (t === "connectors" && row.is_shared === true && !this.ctx.isAdmin)
      throw new Error("Le partage global des connecteurs est réservé à l'administrateur.");
    else if (TABLES[t]?.includes("user_id")) {
      if (t === "skills" && row.is_builtin && !this.ctx.isAdmin)
        throw new Error("Skill intégré protégé.");
      if (t === "user_roles" && this.ctx.isAdmin) {
        if (typeof row.user_id !== "string" || !row.user_id)
          throw new Error("Utilisateur cible manquant.");
      } else row.user_id = userId;
    }
    if (TABLES[t]?.includes("id") && !row.id) row.id = uid();
    return row;
  }
}

function parseSelection(
  table: string,
  selection: string,
): {
  base: string;
  fields: string[] | null;
  relation?: { table: string; fields: string; via: string; key: string; relationName: string };
} {
  const relationMatch = selection.match(/([a-z_]+)\(([^()]*)\)/i);
  let baseSelection = selection;
  let relation: any;
  if (relationMatch) {
    const relTable = relationMatch[1],
      relFields = relationMatch[2];
    if (table === "subscriptions" && relTable === "plans")
      relation = {
        table: relTable,
        fields: relFields,
        via: "plan_id",
        key: "id",
        relationName: relTable,
      };
    if (table === "agent_skills" && relTable === "skills")
      relation = {
        table: relTable,
        fields: relFields,
        via: "skill_id",
        key: "id",
        relationName: relTable,
      };
    if (table === "agent_connectors" && relTable === "connectors")
      relation = {
        table: relTable,
        fields: relFields,
        via: "connector_id",
        key: "id",
        relationName: relTable,
      };
    baseSelection =
      selection.replace(relationMatch[0], "").replace(/,,/g, ",").replace(/^,|,$/g, "") || "*";
  }
  const fields =
    baseSelection.trim() === "*"
      ? null
      : baseSelection
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
  const base = fields ? fields.map((f) => checkedColumn(table, f)).join(",") : "*";
  return { base, fields, relation };
}
async function applyRelation(
  db: D1DatabaseLike,
  table: string,
  rows: any[],
  rel: any,
): Promise<any[]> {
  const out = [];
  for (const row of rows) {
    const key = row[rel.via];
    if (!key) {
      out.push({ ...row, [rel.relationName]: null });
      continue;
    }
    const fields = rel.fields.split(",").map((f: string) => f.trim());
    const cols = fields.map((f: string) => checkedColumn(rel.table, f)).join(",");
    // The linking row has already been owner-scoped and its foreign key validated on write.
    const found = await db
      .prepare(`SELECT ${cols} FROM "${rel.table}" WHERE id=? LIMIT 1`)
      .bind(key)
      .first<any>();
    out.push({ ...row, [rel.relationName]: decodeRow(found) });
  }
  return out;
}
function projectRow(row: any, fields: string[] | null): any {
  if (!fields) return row;
  const out: any = {};
  for (const f of fields) if (f in row) out[f] = row[f];
  if (row.plans !== undefined) out.plans = row.plans;
  if (row.skills !== undefined) out.skills = row.skills;
  return out;
}

interface ClientContext {
  db?: D1DatabaseLike;
  userId?: string;
  isAdmin?: boolean;
  trusted?: boolean;
  storage?: any;
}
export function createD1Client(context: ClientContext = {}) {
  const client: {
    from: (table: string) => QueryBuilder<any[]>;
    auth: any;
    storage: any;
  } = {
    from: (table: string) => new QueryBuilder<any[]>(table, context),
    auth: createAuthFacade(),
    storage: context.storage ?? createStorageFacade(),
  };
  return client;
}

function createAuthFacade() {
  const listeners = new Set<(event: string, session: any) => void>();
  const emit = (event: string, session: any) => listeners.forEach((fn) => fn(event, session));
  const getSession = async () => {
    const r = await fetch("/api/auth", { credentials: "same-origin" });
    const j = (await r.json().catch(() => ({}))) as any;
    const user = j.user
      ? { id: j.user.id, email: j.user.email, user_metadata: { display_name: j.user.display_name } }
      : null;
    const session = user ? { user, access_token: "cookie-session", token_type: "bearer" } : null;
    return { data: { session, user }, error: null };
  };
  const getUser = async () => {
    const { data } = await getSession();
    return { data: { user: data.user }, error: null };
  };
  return {
    getSession,
    getUser,
    onAuthStateChange: (cb: (event: string, session: any) => void) => {
      listeners.add(cb);
      return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } };
    },
    signInWithMsdnToken: async (idToken: string) => {
      const r = await authPost({ action: "msdn", idToken });
      if (!r.error) {
        const s = await getSession();
        emit("SIGNED_IN", s.data.session);
      }
      return r;
    },
    signOut: async () => {
      const r = await authPost({ action: "signout" });
      emit("SIGNED_OUT", null);
      return r;
    },
  };
}
async function authPost(body: any): Promise<any> {
  const r = await fetch("/api/auth", {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body),
  });
  const j = (await r.json().catch(() => ({ error: "Réponse invalide." }))) as any;
  return r.ok
    ? { data: j, error: null }
    : { data: null, error: { message: j.error || "Erreur d'authentification." } };
}

function createStorageFacade() {
  return {
    from: (bucket: string) => ({
      upload: async (path: string, file: Blob | ArrayBuffer | Uint8Array, options: any = {}) => {
        const form = new FormData();
        form.set("bucket", bucket);
        form.set("path", path);
        const blob = file instanceof Blob ? file : new Blob([file as BlobPart]);
        form.set("file", blob, path.split("/").pop() || "upload.bin");
        if (options.contentType) form.set("contentType", options.contentType);
        const r = await fetch("/api/storage/upload", {
          method: "POST",
          body: form,
          credentials: "same-origin",
        });
        const j = (await r.json().catch(() => ({ error: "Réponse invalide." }))) as any;
        return r.ok
          ? { data: { path }, error: null }
          : { data: null, error: { message: j.error || "Échec du transfert." } };
      },
      download: async (path: string) => {
        const r = await fetch(
          "/api/storage/download?bucket=" +
            encodeURIComponent(bucket) +
            "&path=" +
            encodeURIComponent(path),
          { credentials: "same-origin" },
        );
        if (!r.ok)
          return { data: null, error: { message: "Fichier introuvable ou accès refusé." } };
        return { data: await r.blob(), error: null };
      },
      remove: async (paths: string[]) => {
        const r = await fetch("/api/storage/delete", {
          method: "POST",
          headers: { "content-type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ bucket, paths }),
        });
        const j = (await r.json().catch(() => ({ error: "Réponse invalide." }))) as any;
        return r.ok
          ? { data: j, error: null }
          : { data: null, error: { message: j.error || "Suppression impossible." } };
      },
      createSignedUrl: async (path: string, expiresIn = 3600) => {
        const r = await fetch("/api/storage/url", {
          method: "POST",
          headers: { "content-type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ bucket, path, expiresIn }),
        });
        const j = (await r.json().catch(() => ({ error: "Réponse invalide." }))) as any;
        return r.ok
          ? { data: { signedUrl: j.url }, error: null }
          : { data: null, error: { message: j.error || "Lien impossible." } };
      },
      getPublicUrl: (path: string) => ({
        data: {
          publicUrl: `/api/storage/download?bucket=${encodeURIComponent(bucket)}&path=${encodeURIComponent(path)}`,
        },
      }),
    }),
  };
}
