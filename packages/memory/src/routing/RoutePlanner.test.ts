import { toGoal } from "@desirepath/core";
import { describe, expect, it } from "vitest";
import { NavigationGraph } from "../graph/NavigationGraph.js";
import { edge, fp } from "../testing/builders.js";
import { loadTrace } from "../testing/loadTrace.js";
import { RoutePlanner } from "./RoutePlanner.js";
import { eraseLoops } from "./eraseLoops.js";

function graphOf(...edges: ReturnType<typeof edge>[]): NavigationGraph {
  const g = new NavigationGraph();
  for (const e of edges) g.upsert(e);
  return g;
}
const hops = (r: { steps: { to: { hash: string } }[] } | null) =>
  r?.steps.map((s) => s.to.hash).join(">");

describe("RoutePlanner.planTo", () => {
  it("picks the cheaper of two routes", () => {
    const g = graphOf(
      edge("a", "b", { ms: 100 }),
      edge("b", "z", { ms: 100 }),
      edge("a", "c", { ms: 500 }),
      edge("c", "z", { ms: 500 }),
    );
    const route = new RoutePlanner(g).planTo(fp("a"), fp("z"));
    expect(hops(route)).toBe("b>z");
    expect(route?.expectedCostMs).toBe(200);
    expect(route?.from).toEqual(fp("a"));
    expect(route?.to).toEqual(fp("z"));
  });

  it("prefers a reliable longer route over a flaky short one", () => {
    const g = graphOf(
      edge("a", "z", { ms: 100, rate: 0.3 }), // 100 + 2000*1.20 = 2504
      edge("a", "m", { ms: 400 }),
      edge("m", "z", { ms: 400 }), // 800
    );
    expect(hops(new RoutePlanner(g).planTo(fp("a"), fp("z")))).toBe("m>z");
    expect(hops(new RoutePlanner(g, { lambda: 0 }).planTo(fp("a"), fp("z")))).toBe("z");
  });

  it("returns null when unreachable and an empty route when already there", async () => {
    const g = graphOf(edge("a", "b"), edge("c", "d"));
    const p = new RoutePlanner(g);
    expect(p.planTo(fp("a"), fp("d"))).toBeNull();
    expect(p.planTo(fp("zzz"), fp("d"))).toBeNull();
    expect(p.planTo(fp("a"), fp("a"))).toMatchObject({ steps: [], expectedCostMs: 0 });
    expect(await p.plan(fp("a"), toGoal("anything"))).toBeNull();
  });

  it("terminates on cycles", () => {
    const g = graphOf(edge("a", "b"), edge("b", "a"), edge("b", "c"));
    expect(hops(new RoutePlanner(g).planTo(fp("a"), fp("c")))).toBe("b>c");
  });
});

describe("RoutePlanner.plan (goal targets and requires)", () => {
  it("routes to the cheapest recorded terminal state of the goal", async () => {
    const g = graphOf(edge("a", "x", { ms: 900 }), edge("a", "y", { ms: 100 }));
    g.markGoalReached("view orders", fp("x"));
    g.markGoalReached("view orders", fp("y"));
    const route = await new RoutePlanner(g).plan(fp("a"), toGoal("view orders"));
    expect(route?.to).toEqual(fp("y"));
  });

  it("never routes around a requires edge (login)", async () => {
    const g = graphOf(
      edge("home", "login", { ms: 100 }),
      edge("login", "dashboard", { ms: 100, requires: true }),
      edge("dashboard", "orders", { ms: 100 }),
      edge("home", "orders", { ms: 50 }), // tempting guest shortcut
    );
    g.markGoalRun("see orders", [
      edge("home", "login"),
      edge("login", "dashboard", { requires: true }),
      edge("dashboard", "orders"),
    ]);
    const planner = new RoutePlanner(g);
    const route = await planner.plan(fp("home"), toGoal("see orders"));
    expect(hops(route)).toBe("login>dashboard>orders");
    // without the precondition the shortcut wins:
    expect(hops(planner.planTo(fp("home"), fp("orders")))).toBe("orders");
    // already in the required state: no need to repeat it
    expect(hops(await planner.plan(fp("dashboard"), toGoal("see orders")))).toBe("orders");
  });

  it("returns null when the only routes skip the requirement", async () => {
    const g = graphOf(edge("home", "orders"), edge("login", "dashboard", { requires: true }));
    g.markGoalReached("see orders", fp("orders"), [fp("dashboard")]);
    expect(await new RoutePlanner(g).plan(fp("home"), toGoal("see orders"))).toBeNull();
  });

  it("plans on a loop-erased recorded trace", async () => {
    const trace = loadTrace("spa-detour");
    const g = new NavigationGraph();
    for (const t of trace) g.upsert(t);
    g.markGoalRun("view orders", eraseLoops(trace));
    const first = trace[0];
    if (!first) throw new Error("empty fixture");
    const route = await new RoutePlanner(g).plan(first.from, toGoal("view orders"));
    expect(hops(route)).toBe("account>orders");
  });
});
