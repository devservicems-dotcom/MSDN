// Base D1 de test : vraie base SQLite en mémoire + vraies migrations, avec l'interface de Cloudflare D1 (prepare/bind/all/first/run/batch).
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

class Stmt {
  private binds: unknown[] = [];
  constructor(
    private db: DatabaseSync,
    private sql: string,
  ) {}
  bind(...values: unknown[]): this {
    this.binds = values.map((v) => {
      if (v === undefined)
        throw new Error("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
      if (typeof v === "boolean") return v ? 1 : 0; // D1 convertit les booléens
      if (v !== null && typeof v === "object" && !(v instanceof Uint8Array))
        throw new Error("D1_TYPE_ERROR: objet non pris en charge");
      return v;
    });
    return this;
  }
  async all<T = any>(): Promise<{ results: T[]; success: boolean }> {
    return {
      results: this.db.prepare(this.sql).all(...(this.binds as any[])) as T[],
      success: true,
    };
  }
  async first<T = any>(): Promise<T | null> {
    return (this.db.prepare(this.sql).get(...(this.binds as any[])) as T | undefined) ?? null;
  }
  async run(): Promise<{ success: boolean }> {
    this.db.prepare(this.sql).run(...(this.binds as any[]));
    return { success: true };
  }
}

export interface TestD1 {
  prepare(sql: string): Stmt;
  batch(stmts: Stmt[]): Promise<unknown[]>;
  exec(sql: string): Promise<void>;
  raw: DatabaseSync;
}

export function createTestD1(): TestD1 {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys = ON");
  const dir = path.resolve(__dirname, "../../../migrations");
  for (const f of readdirSync(dir)
    .filter((x) => x.endsWith(".sql"))
    .sort())
    raw.exec(readFileSync(path.join(dir, f), "utf8"));
  return {
    raw,
    prepare: (sql) => new Stmt(raw, sql),
    batch: async (stmts) => {
      raw.exec("BEGIN");
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        raw.exec("COMMIT");
        return out;
      } catch (e) {
        raw.exec("ROLLBACK");
        throw e;
      }
    },
    exec: async (sql) => void raw.exec(sql),
  };
}

export function seedUser(
  d1: TestD1,
  id: string,
  email: string,
  opts: { admin?: boolean } = {},
): void {
  d1.raw
    .exec(`INSERT INTO users(id,email,password_hash,display_name,email_verified,auth_provider) VALUES('${id}','${email}',NULL,'${email.split("@")[0]}',1,'msdn');
INSERT INTO profiles(id,email,display_name) VALUES('${id}','${email}','${email.split("@")[0]}');
INSERT INTO user_settings(user_id,free_only,spend_cap_usd) VALUES('${id}',1,0);
INSERT INTO subscriptions(user_id,plan_id,status) VALUES('${id}','free','active');
INSERT INTO user_roles(id,user_id,role) VALUES('${crypto.randomUUID()}','${id}','${opts.admin ? "admin" : "user"}');`);
}
