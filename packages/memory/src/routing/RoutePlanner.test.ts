import { toGoal, transitionKey } from "@desirepath/core";
import { describe, expect, it } from "vitest";
import { NavigationGraph } from "../graph/NavigationGraph.js";
import { edge, fp } from "../testing/builders.js";
import { loadTrace } from "../testing/loadTrace.js";
import { goalRoute } from "./goalRoute.js";
import { RoutePlanner } from "./RoutePlanner.js";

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

/** Learns `trace` as a route to `goal`; every state has its own URL. */
function learn(g: NavigationGraph, goal: string, trace: ReturnType<typeof edge>[]): void {
  for (const t of trace) g.upsert(t);
  const route = goalRoute(trace, { evidence: [], urlOf: (s) => s.hash });
  if (!route) throw new Error("not a route");
  g.addGoalRoute(goal, route);
}

describe("RoutePlanner.plan", () => {
  const SHOP = [
    edge("home", "mug", { ms: 100 }),
    edge("mug", "mug", { ms: 100, sideEffect: true }),
    edge("mug", "cart", { ms: 100 }),
  ];

  it("takes the cheapest recorded way to the goal", async () => {
    const g = new NavigationGraph();
    learn(g, "view orders", [edge("a", "x", { ms: 900 })]);
    learn(g, "view orders", [edge("a", "y", { ms: 100 })]);
    const route = await new RoutePlanner(g).plan(fp("a"), toGoal("view orders"));
    expect(route?.to).toEqual(fp("y"));
  });

  it("shortens the way to the first step that changed something, and nothing after it", async () => {
    const g = graphOf(edge("home", "cart", { ms: 1 }), edge("start", "mug", { ms: 1 }));
    learn(g, "buy", [edge("start", "home"), ...SHOP]);
    const planner = new RoutePlanner(g);
    const route = await planner.plan(fp("start"), toGoal("buy"));
    expect(hops(route)).toBe("mug>mug>cart");
    expect(route?.free).toBe(1);
    // Behind the step that matters there is no known way to have done it.
    expect(await planner.plan(fp("cart"), toGoal("buy"))).toBeNull();
  });

  it("never takes another goal's step that changed something", async () => {
    const g = graphOf(edge("a", "z", { ms: 1, sideEffect: true }));
    learn(g, "go", [edge("a", "m"), edge("m", "z")]);
    expect(hops(await new RoutePlanner(g).plan(fp("a"), toGoal("go")))).toBe("m>z");
  });

  it("follows a recorded run whose page changed on its own between two steps", async () => {
    const g = new NavigationGraph();
    learn(g, "go", [edge("a", "loading"), edge("loaded", "z")]);
    const planner = new RoutePlanner(g);
    expect(hops(await planner.plan(fp("a"), toGoal("go")))).toBe("loading>z");
    expect(hops(await planner.plan(fp("loaded"), toGoal("go")))).toBe("z");
  });

  it("rejoins the rest of a route without leaving the document", () => {
    const goto = edge("x", "mug", { ms: 1, action: { kind: "goto", url: "http://shop.test/mug" } });
    const rest = SHOP.slice(1);
    expect(new RoutePlanner(graphOf(...SHOP, goto)).rejoin(fp("x"), rest)).toBeNull();
    const planner = new RoutePlanner(graphOf(...SHOP, goto, edge("x", "mug", { ms: 900 })));
    expect(planner.rejoin(fp("x"), rest)?.map((t) => t.to.hash)).toEqual(["mug", "mug", "cart"]);
  });

  it("plans on a loop-erased recorded trace", async () => {
    const trace = loadTrace("spa-detour");
    const g = new NavigationGraph();
    learn(g, "view orders", trace);
    const first = trace[0];
    if (!first) throw new Error("empty fixture");
    const route = await new RoutePlanner(g).plan(first.from, toGoal("view orders"));
    expect(hops(route)).toBe("account>orders");
  });

  it("prefers the reliable long way once the short one failed in practice", async () => {
    const g = graphOf(edge("a", "m", { ms: 300 }), edge("m", "z", { ms: 300 }));
    const short = edge("a", "z", { ms: 100, hits: 1 });
    learn(g, "go", [short]);
    const planner = new RoutePlanner(g);
    expect(hops(await planner.plan(fp("a"), toGoal("go")))).toBe("z");
    for (let i = 0; i < 4; i++) g.recordOutcome(transitionKey(short), { ok: false, durationMs: 0 });
    expect(hops(await planner.plan(fp("a"), toGoal("go")))).toBe("m>z");
  });
});

describe("goalRoute", () => {
  const known = { evidence: [], urlOf: (s: { hash: string }) => s.hash.split("/")[0] };

  it("binds every step from the first one that changed the page without leaving its URL", () => {
    const steps = [edge("home", "list"), edge("list", "list/menu"), edge("list/menu", "cart")];
    expect(goalRoute(steps, known)?.free).toBe(1);
  });

  it("refuses a run that typed a text only that run knew", () => {
    const target = { role: "textbox", name: "Note", locator: "l" };
    const fill = (value?: string) =>
      edge("a", "a", { sideEffect: true, action: { kind: "fill", target, value } });
    expect(goalRoute([fill()], known)).toBeNull();
    expect(goalRoute([fill("%note%")], known)).not.toBeNull();
    expect(goalRoute([], known)).toBeNull();
  });
});
