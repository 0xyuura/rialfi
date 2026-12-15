import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { REPO_ROOT, loadConfig } from "../config.js";
import { createDb, type Db } from "../db.js";

export async function migrate(db: Db, log = console.log): Promise<string[]> {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  const dir = path.join(REPO_ROOT, "db/migrations");
  const done = new Set((await db.query("SELECT name FROM schema_migrations")).rows.map((r) => r.name as string));
  const applied: string[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    if (done.has(f)) continue;
    const c = await db.connect();
    try {
      await c.query("BEGIN");
      await c.query(readFileSync(path.join(dir, f), "utf8"));
      await c.query("INSERT INTO schema_migrations(name) VALUES ($1)", [f]);
      await c.query("COMMIT");
      applied.push(f);
      log(`applied ${f}`);
    } catch (e) {
      await c.query("ROLLBACK");
      throw new Error(`migration ${f} failed: ${(e as Error).message}`);
    } finally {
      c.release();
    }
  }
  return applied;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = createDb(loadConfig().databaseUrl);
  migrate(db)
    .then((a) => console.log(a.length ? `done (${a.length} applied)` : "up to date"))
    .finally(() => db.end());
}
