import { existsSync } from "node:fs";
import type { Database } from "better-sqlite3";
import { MIGRATIONS } from "./migrations.js";

const NEWEST = Math.max(...MIGRATIONS.map((m) => m.version));

/** The file was written by a newer program version; nothing in it was touched. */
export class NewerDatabaseError extends Error {
  constructor(path: string, version: number) {
    super(
      `The database ${path} has format ${version}, but this version of desirepath only knows formats up to ` +
        `${NEWEST}. Update desirepath, or use another dbPath. The file was not changed.`,
    );
    this.name = "NewerDatabaseError";
  }
}

/** Applies pending migrations, tracked via PRAGMA user_version. An existing file is copied first. */
export function migrate(db: Database): void {
  const current = Number(db.pragma("user_version", { simple: true }));
  if (current > NEWEST) throw new NewerDatabaseError(db.name, current);
  const pending = MIGRATIONS.filter((m) => m.version > current);
  if (pending.length > 0 && current > 0) backUp(db, current);
  for (const m of pending) {
    db.transaction(() => {
      db.exec(m.sql);
      db.pragma(`user_version = ${m.version}`);
    })();
  }
}

/** One copy per format, next to the file: `<file>.v3.bak`. A copy that exists is never replaced. */
function backUp(db: Database, version: number): void {
  if (db.memory) return;
  const copy = `${db.name}.v${version}.bak`;
  if (!existsSync(copy)) db.prepare("VACUUM INTO ?").run(copy);
}
