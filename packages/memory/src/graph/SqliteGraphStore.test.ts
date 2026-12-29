import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { toGoal, transitionKey } from "@desirepath/core";
import { describe, expect, it } from "vitest";
import { edge, fp } from "../testing/builders.js";
import { LiteralValueError } from "./placeholders.js";
import { SqliteGraphStore } from "./SqliteGraphStore.js";

describe("SqliteGraphStore", () => {
  it("round-trips transitions and answers outgoing()", async () => {
    const store = new SqliteGraphStore(":memory:");
    const a = edge("home", "cart", { sideEffect: true, requires: true, ms: 250, rate: 0.9 });
    const b = edge("home", "account");
    await store.upsertTransition(a);
    await store.upsertTransition(b);
    await store.upsertTransition(edge("cart", "home"));
    const out = await store.outgoing(fp("home"));
    expect(out).toHaveLength(2);
    expect(out).toContainEqual(a);
    expect(await store.outgoing(fp("nowhere"))).toEqual([]);
    expect(await store.outgoing(fp("home", "http://other.test"))).toEqual([]);
    store.close();
  });

  it("merges a re-observed edge instead of duplicating", async () => {
    const store = new SqliteGraphStore();
    await store.upsertTransition(edge("a", "b", { ms: 100 }));
    await store.upsertTransition(edge("a", "b", { ms: 300, sideEffect: true }));
    const [t] = await store.outgoing(fp("a"));
    expect(t?.stats.hits).toBe(2);
    expect(t?.sideEffect).toBe(true);
    expect(t?.cost.medianDurationMs).toBe(200);
    expect(store.loadGraph().allTransitions()).toHaveLength(1);
  });

  it("recordOutcome updates successRate and rolling median", async () => {
    const store = new SqliteGraphStore();
    const t = edge("a", "b", { ms: 100 });
    await store.upsertTransition(t);
    const key = transitionKey(t);
    await store.recordOutcome(key, { ok: true, durationMs: 300 });
    await store.recordOutcome(key, { ok: true, durationMs: 200 });
    let [cur] = await store.outgoing(fp("a"));
    expect(cur?.cost.medianDurationMs).toBe(200); // median of 100,300,200
    expect(cur?.cost.successRate).toBe(1);
    await store.recordOutcome(key, { ok: false, durationMs: 9999 });
    [cur] = await store.outgoing(fp("a"));
    expect(cur?.stats).toMatchObject({ hits: 3, failures: 1 });
    expect(cur?.cost.successRate).toBeCloseTo(0.75);
    expect(cur?.cost.medianDurationMs).toBe(200); // failure duration ignored
  });

  it("keeps only the last 20 durations", async () => {
    const store = new SqliteGraphStore();
    const t = edge("a", "b", { ms: 100000 });
    await store.upsertTransition(t);
    for (let i = 0; i < 20; i++)
      await store.recordOutcome(transitionKey(t), { ok: true, durationMs: 10 });
    const [cur] = await store.outgoing(fp("a"));
    expect(cur?.cost.medianDurationMs).toBe(10); // the 100000 seed fell out of the window
  });

  it("ignores outcomes for unknown edges", async () => {
    const store = new SqliteGraphStore();
    await expect(
      store.recordOutcome(transitionKey(edge("x", "y")), { ok: true, durationMs: 1 }),
    ).resolves.toBeUndefined();
  });

  it("rejects literal values, accepts placeholders", async () => {
    const store = new SqliteGraphStore();
    const fill = (value: string) =>
      edge("login", "home", {
        action: { kind: "fill", target: { role: "textbox", name: "Email", locator: "l" }, value },
      });
    await expect(store.upsertTransition(fill("me@example.com"))).rejects.toThrow(LiteralValueError);
    await expect(store.upsertTransition(fill("%email%"))).resolves.toBeUndefined();
    expect(await store.outgoing(fp("login"))).toHaveLength(1);
  });

  it("loadGraph restores edges, durations and goal routes", async () => {
    const store = new SqliteGraphStore();
    const t = edge("a", "b", { ms: 100 });
    await store.upsertTransition(t);
    const route = { state: fp("b"), steps: [transitionKey(t)], free: 0, evidence: ["Log out"] };
    const other = { ...route, steps: [], evidence: [] };
    await store.recordGoalRoute("login", { ...route, evidence: [] });
    await store.recordGoalRoute("Login ", route);
    await store.recordGoalRoute("login", other);
    const g = store.loadGraph();
    expect(g.outgoing(fp("a"))).toEqual([t]);
    expect(g.goalRoutes("LOGIN")).toEqual([route, other]);
    g.recordOutcome(transitionKey(t), { ok: true, durationMs: 300 });
    expect(g.get(transitionKey(t))?.cost.medianDurationMs).toBe(200);
    await store.forgetGoalRoute("login", route);
    expect(store.loadGraph().goalRoutes("login")).toEqual([other]);
  });
});

describe("a file from before shortcuts were computed", () => {
  it("loses those nobody ever took", async () => {
    const dir = mkdtempSync(join(tmpdir(), "desirepath-store-"));
    const path = join(dir, "graph.db");
    const goto = (to: string, hits: number) => ({
      ...edge("home", to),
      goal: toGoal("goto"),
      action: { kind: "goto" as const, url: `http://shop.test/${to}` },
      stats: { hits, failures: 0, lastSeen: "2026-12-11T00:00:00.000Z" },
    });
    const before = new SqliteGraphStore(path);
    for (const t of [goto("cart", 0), goto("orders", 1), edge("home", "cart")]) {
      await before.upsertTransition(t);
    }
    before.close();
    const after = new SqliteGraphStore(path);
    const left = await after.outgoing(fp("home"));
    expect(left.map((t) => `${t.action.kind} ${t.to.hash}`)).toEqual(["goto orders", "click cart"]);
    after.close();
    rmSync(dir, { recursive: true });
  });
});

describe("SqliteGraphStore sidecar tables", () => {
  it("keeps the first URL per state and the last goal run, normalizing the goal", async () => {
    const store = new SqliteGraphStore(":memory:");
    const state = { version: 2 as const, origin: "http://a.test", hash: "h1" };
    await store.recordStateUrl({ state, url: "http://a.test/x" });
    await store.recordStateUrl({ state, url: "http://a.test/y" });
    expect(await store.stateUrls()).toEqual([{ state, url: "http://a.test/x" }]);

    expect(await store.goalRun("Open  Orders")).toBeUndefined();
    await store.recordGoalRun("Open  Orders", { steps: 4, durationMs: 900 });
    await store.recordGoalRun("open orders", { steps: 3, durationMs: 700 });
    expect(await store.goalRun("OPEN orders")).toEqual({ steps: 3, durationMs: 700 });
    store.close();
  });
});
