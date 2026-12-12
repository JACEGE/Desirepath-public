import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterAll, describe, expect, it } from "vitest";
import type { Candidate } from "@desirepath/core";
import { edge, fp } from "../testing/builders.js";
import { fingerprintState } from "../fingerprint/fingerprintState.js";
import { SqliteGraphStore } from "./SqliteGraphStore.js";

const dir = mkdtempSync(join(tmpdir(), "dp-fpv-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const link = (name: string, offscreen: boolean): Candidate => ({
  id: name,
  role: "link",
  name,
  actions: ["click"],
  box: { x: 0, y: offscreen ? 5000 : 0, w: 1, h: 1 },
  source: "dom",
  locator: `role=link[name="${name}"s]`,
  ...(offscreen ? { status: { offscreen: true } } : {}),
});

describe("fingerprint version 2", () => {
  it("is the same wherever the page is scrolled", () => {
    const top = fingerprintState("http://a.test/x", [link("Home", false), link("Far", true)]);
    const bottom = fingerprintState("http://a.test/x", [link("Home", true), link("Far", false)]);
    expect(bottom).toEqual(top);
    expect(top.version).toBe(2);
  });

  it("drops version-1 edges, goal targets and state urls (keeping version 2) when an old database opens", async () => {
    const path = join(dir, "old.db");
    const old = (name: string) => ({ ...fp(name), version: 1 as const });
    const first = new SqliteGraphStore(path);
    await first.upsertTransition({ ...edge("a", "b"), from: old("a"), to: old("b") });
    await first.markGoalReached("test", fp("b"));
    await first.recordStateUrl({ state: fp("a"), url: "http://shop.test/" });
    await first.upsertTransition({
      ...edge("c", "d"),
      from: { ...fp("c"), version: 2 },
      to: { ...fp("d"), version: 2 },
    });
    first.close();
    // Make it look like a database from before fingerprint version 2 existed.
    const raw = new Database(path);
    raw.pragma("user_version = 2");
    raw.close();

    const store = new SqliteGraphStore(path);
    expect(await store.outgoing(old("a"))).toEqual([]);
    expect(await store.stateUrls()).toEqual([]);
    expect(await store.outgoing(fp("c"))).toHaveLength(1);
    // New edges work as usual after the migration.
    await store.upsertTransition(edge("e", "f"));
    expect(await store.outgoing(fp("e"))).toHaveLength(1);
    store.close();
  });

  it("keeps version-2 edges and still reads them across reopen", async () => {
    const path = join(dir, "new.db");
    const v2 = (name: string) => ({ ...fp(name), version: 2 as const });
    const first = new SqliteGraphStore(path);
    await first.upsertTransition({ ...edge("a", "b"), from: v2("a"), to: v2("b") });
    first.close();
    const again = new SqliteGraphStore(path);
    expect((await again.outgoing(v2("a"))).map((t) => t.to.version)).toEqual([2]);
    again.close();
  });
});
