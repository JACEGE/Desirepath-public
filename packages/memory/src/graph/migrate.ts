import type { Database } from "better-sqlite3";
import { MIGRATIONS } from "./migrations.js";

/** Applies pending migrations, tracked via PRAGMA user_version. */
export function migrate(db: Database): void {
  const current = Number(db.pragma("user_version", { simple: true }));
  for (const m of MIGRATIONS) {
    if (m.version <= current) continue;
    db.transaction(() => {
      db.exec(m.sql);
      db.pragma(`user_version = ${m.version}`);
    })();
  }
}
