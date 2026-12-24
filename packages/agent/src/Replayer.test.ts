import { describe, expect, it } from "vitest";
import {
  type Action,
  type Candidate,
  type StateFingerprint,
  type Transition,
  toGoal,
  transitionKey,
} from "@desirepath/core";
import { NavigationGraph, RoutePlanner, SqliteGraphStore } from "@desirepath/memory";
import { silentLogger } from "@desirepath/decision";
import { EdgeRunner } from "./EdgeRunner.js";
import { type ReplayVerdict, Replayer } from "./Replayer.js";
import type { Observation } from "./StateObserver.js";
import type { StepActor } from "./StepActor.js";

const fp = (hash: string): StateFingerprint => ({ version: 2, origin: "http://t.test", hash });
const cand = (name: string): Candidate => ({
  id: name,
  role: "button",
  name,
  actions: ["click"],
  box: { x: 0, y: 0, w: 1, h: 1 },
  source: "dom",
  locator: `getByRole('button',{name:'${name}'})`,
});
const click = (name: string): Action => ({
  kind: "click",
  target: { role: "button", name, locator: cand(name).locator },
});
const edge = (from: string, name: string, to: string, ms = 100): Transition => ({
  from: fp(from),
  to: fp(to),
  goal: "go",
  action: click(name),
  sideEffect: false,
  requires: false,
  cost: { medianDurationMs: ms, successRate: 1 },
  stats: { hits: 1, failures: 0, lastSeen: "2026-12-11T00:00:00.000Z" },
  decidedBy: "llm",
});

/**
 * A tiny fake web: (state, clicked button) -> state. Unknown clicks fail like a missing element.
 * `sends` = a click sends something, which the page may not show.
 */
function fakeWorld(start: string, moves: Record<string, string>, sends = true) {
  let at = start;
  const visible = (): Candidate[] =>
    Object.keys(moves)
      .filter((k) => k.startsWith(`${at}|`))
      .map((k) => cand(k.split("|")[1] ?? ""));
  const clicked: string[] = [];
  const observer = {
    observe: async (): Promise<Observation> => ({
      candidates: visible(),
      state: fp(at),
      url: "http://t.test/",
    }),
    enrich: async (o: Observation) => o,
  };
  const actor: Pick<StepActor, "act" | "answer"> = {
    act: async ({ exec }) => {
      const name = /name:'(.*)'/.exec("locator" in exec ? exec.locator : "")?.[1] ?? "";
      clicked.push(name);
      at = moves[`${at}|${name}`] ?? at;
      return { ok: true, durationMs: 5, sideEffect: sends };
    },
    answer: async () => "none",
  };
  return { observer, actor, clicked };
}

/** `route`: the edges recorded for the goal, by default all of them; those before `free` only navigate. */
async function setup(
  edges: Transition[],
  world: ReturnType<typeof fakeWorld>,
  {
    route = edges,
    free = Infinity,
    verdict = "proved",
  }: { route?: Transition[]; free?: number; verdict?: ReplayVerdict } = {},
) {
  const store = new SqliteGraphStore(":memory:");
  for (const e of edges) await store.upsertTransition(e);
  const steps = route.map(transitionKey);
  await store.recordGoalRoute("go", {
    state: fp("G"),
    steps,
    free: Math.min(free, steps.length),
    evidence: [],
  });
  const graph: NavigationGraph = store.loadGraph();
  const replayer = new Replayer({
    graph,
    planner: new RoutePlanner(graph),
    store,
    observer: world.observer,
    runner: new EdgeRunner({
      actor: world.actor,
      variables: {},
      wait: { until: () => Promise.reject(new Error("no route here waits")) },
      logger: silentLogger,
    }),
    proves: async () => verdict,
    maxReplans: 3,
    logger: silentLogger,
  });
  return { store, replayer };
}

const signal = new AbortController().signal;

describe("Replayer", () => {
  it("follows the planned route and records hits", async () => {
    const edges = [edge("S0", "a", "S1"), edge("S1", "b", "G")];
    const world = fakeWorld("S0", { "S0|a": "S1", "S1|b": "G" });
    const { store, replayer } = await setup(edges, world);
    const out = await replayer.run(toGoal("go"), signal);
    expect(out).toMatchObject({ status: "success", steps: 2, replans: 0 });
    expect(out.transitions.map((t) => t.decidedBy)).toEqual(["graph", "graph"]);
    const [first] = await store.outgoing(fp("S0"));
    expect(first?.stats).toMatchObject({ hits: 2, failures: 0 });
  });

  it("re-plans from an unexpected but known state and uses the alternative route", async () => {
    // Cheap route S0 -a-> S1 -b-> G, but clicking a lands in X; X -c-> G is known.
    const edges = [
      edge("S0", "a", "S1", 10),
      edge("S1", "b", "G", 10),
      edge("S0", "d", "X", 500),
      edge("X", "c", "G", 10),
    ];
    const world = fakeWorld("S0", { "S0|a": "X", "S0|d": "X", "S1|b": "G", "X|c": "G" });
    const { store, replayer } = await setup(edges, world, { route: edges.slice(0, 2) });
    const out = await replayer.run(toGoal("go"), signal);
    expect(out).toMatchObject({ status: "success", replans: 1 });
    expect(world.clicked).toEqual(["a", "c"]);
    const stored = await store.outgoing(fp("S0"));
    const a = stored.find((t) => transitionKey(t) === transitionKey(edge("S0", "a", "S1")));
    expect(a?.stats.failures).toBe(1);
  });

  it("hands over when the element is gone, without acting", async () => {
    const edges = [edge("S0", "a", "G")];
    const world = fakeWorld("S0", {});
    const { store, replayer } = await setup(edges, world);
    const out = await replayer.run(toGoal("go"), signal);
    expect(out).toMatchObject({ status: "handoff", steps: 0 });
    expect(world.clicked).toEqual([]);
    expect((await store.outgoing(fp("S0")))[0]?.stats.failures).toBe(1);
  });

  it("hands over after a missing step instead of repeating the self-loops in front of it", async () => {
    // Route: fill-like self-loop f, then a -> G. "a" is not on the page, so the route cannot finish;
    // re-planning yields the same route, which must not run f again.
    const edges = [{ ...edge("S0", "f", "S0"), sideEffect: true }, edge("S0", "a", "G")];
    const world = fakeWorld("S0", { "S0|f": "S0" });
    const { replayer } = await setup(edges, world, { free: 0 });
    const out = await replayer.run(toGoal("go"), signal);
    expect(out).toMatchObject({ status: "handoff", reason: "route step failed" });
    expect(out.outdated).toHaveLength(1);
    expect(world.clicked).toEqual(["f"]);
  });

  it("stops at a step that had an effect when it was learned and has none now", async () => {
    const edges = [{ ...edge("S0", "f", "S0"), sideEffect: true }, edge("S0", "a", "G")];
    const world = fakeWorld("S0", { "S0|f": "S0", "S0|a": "G" }, false);
    const { store, replayer } = await setup(edges, world, { free: 0 });
    const out = await replayer.run(toGoal("go"), signal);
    expect(out).toMatchObject({ status: "handoff", steps: 1, refuted: [] });
    expect(out.reason).toContain("no effect");
    expect(world.clicked).toEqual(["f"]);
    // Neither the next route nor the planner takes it for a step that worked.
    expect(out.transitions).toMatchObject([{ sideEffect: false }]);
    expect((await store.outgoing(fp("S0")))[0]?.stats.failures).toBe(1);
  });

  it("sees the effect of a listed button on a drawing", async () => {
    const edges = [{ ...edge("S0", "f", "S0"), sideEffect: true }, edge("S0", "a", "G")];
    const world = fakeWorld("S0", { "S0|f": "S0", "S0|a": "G" }, false);
    const enrich = async (o: Observation) => ({ ...o, frame: `${world.clicked.length} clicks` });
    const drawn = { ...world, observer: { ...world.observer, enrich } };
    const { replayer } = await setup(edges, drawn, { free: 0 });
    const out = await replayer.run(toGoal("go"), signal);
    expect(out).toMatchObject({ status: "success", steps: 2 });
    expect(world.clicked).toEqual(["f", "a"]);
  });

  it.each([
    ["unproved", 1],
    ["unchecked", 0],
  ] as const)("hands over at the end of a route when the goal is %s", async (verdict, refuted) => {
    const world = fakeWorld("S0", { "S0|a": "G" });
    const { replayer } = await setup([edge("S0", "a", "G")], world, { verdict });
    const out = await replayer.run(toGoal("go"), signal);
    expect(out).toMatchObject({ status: "handoff", steps: 1 });
    expect(out.refuted).toHaveLength(refuted);
  });
});
