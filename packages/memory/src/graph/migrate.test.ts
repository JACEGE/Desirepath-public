import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { edge } from "../testing/builders.js";
import { NewerDatabaseError } from "./migrate.js";
import { MIGRATIONS } from "./migrations.js";
import { SqliteGraphStore } from "./SqliteGraphStore.js";

let dir: string;
let path: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "desirepath-migrate-"));
  path = join(dir, "graph.db");
});
afterEach(() => rmSync(dir, { recursive: true }));

/** A database as version 3 of the program left it, with one learned goal. */
function versionThree(): void {
  const db = new Database(path);
  for (const m of MIGRATIONS.filter((x) => x.version <= 3)) db.exec(m.sql);
  db.exec("INSERT INTO goal_targets VALUES ('log in', 'http://x', 'h', '[]')");
  db.pragma("user_version = 3");
  db.close();
}

function goalsIn(file: string): unknown[] {
  const db = new Database(file, { readonly: true });
  const rows = db.prepare("SELECT goal FROM goal_targets").all();
  db.close();
  return rows;
}

describe("migrate", () => {
  it("copies an old file once before changing it and keeps the old goals in place", () => {
    versionThree();
    new SqliteGraphStore(path).close();
    const copy = `${path}.v3.bak`;
    expect(goalsIn(copy)).toEqual([{ goal: "log in" }]);
    expect(goalsIn(path)).toEqual([{ goal: "log in" }]);
    rmSync(copy);
    new SqliteGraphStore(path).close();
    expect(existsSync(copy)).toBe(false);
  });

  it("makes no copy of a new file", () => {
    new SqliteGraphStore(path).close();
    expect(existsSync(`${path}.v0.bak`)).toBe(false);
  });

  it("refuses a file of a newer program version with a clear message and leaves it alone", async () => {
    const store = new SqliteGraphStore(path);
    await store.upsertTransition(edge("a", "b"));
    store.close();
    const db = new Database(path);
    db.pragma("user_version = 99");
    db.close();
    expect(() => new SqliteGraphStore(path)).toThrow(NewerDatabaseError);
    expect(() => new SqliteGraphStore(path)).toThrow(/format 99.*Update desirepath/);
    const after = new Database(path, { readonly: true });
    expect(after.prepare("SELECT count(*) AS n FROM transitions").get()).toEqual({ n: 1 });
    after.close();
  });
});
