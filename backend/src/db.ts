import { readFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Config } from "./config.ts";

export type Row = Record<string, unknown>;

export interface Db {
  query<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T | undefined>;
  close(): Promise<void>;
}

/** Postgres in production (DATABASE_URL), embedded PGlite otherwise. Same SQL for both. */
export async function openDb(cfg: Config): Promise<Db> {
  let exec: (sql: string, params?: unknown[]) => Promise<{ rows: Row[] }>;
  let execScript: (sql: string) => Promise<void>;
  let close: () => Promise<void>;

  if (cfg.DATABASE_URL) {
    const pg = await import("pg");
    const pool = new pg.default.Pool({ connectionString: cfg.DATABASE_URL, max: 10 });
    exec = (sql, params) => pool.query(sql, params as unknown[]);
    execScript = async (sql) => {
      await pool.query(sql);
    };
    close = () => pool.end();
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const dir = cfg.DATA_DIR === "memory" ? undefined : cfg.DATA_DIR;
    if (dir) mkdirSync(dir, { recursive: true });
    const lite = new PGlite(dir);
    exec = (sql, params) => lite.query(sql, params as unknown[]) as Promise<{ rows: Row[] }>;
    execScript = async (sql) => {
      await lite.exec(sql);
    };
    close = () => lite.close();
  }

  const schema = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "schema.sql"), "utf8");
  await execScript(schema);

  const db: Db = {
    async query<T extends Row = Row>(sql: string, params?: unknown[]) {
      if (cfg.DEBUG_SQL) console.debug("[sql]", sql.replace(/\s+/g, " ").slice(0, 200), params);
      return (await exec(sql, params)).rows as T[];
    },
    async one<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T | undefined> {
      const rows = (await exec(sql, params)).rows as T[];
      return rows[0];
    },
    close,
  };
  return db;
}

export async function kvGet(db: Db, k: string): Promise<string | undefined> {
  return (await db.one<{ v: string }>("SELECT v FROM kv WHERE k = $1", [k]))?.v;
}

export async function kvSet(db: Db, k: string, v: string): Promise<void> {
  await db.query("INSERT INTO kv (k, v) VALUES ($1, $2) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v", [k, v]);
}
