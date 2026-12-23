import { type TransitionKey, toGoal, transitionKey } from "@desirepath/core";
import { describe, expect, it } from "vitest";
import { NavigationGraph } from "../graph/NavigationGraph.js";
import { edge, fp } from "../testing/builders.js";
import { RoutePlanner } from "./RoutePlanner.js";

function graphOf(...edges: ReturnType<typeof edge>[]): NavigationGraph {
  const g = new NavigationGraph();
  for (const e of edges) g.upsert(e);
  return g;
}
const names = (r: { steps: { action: unknown }[] } | null) =>
  r?.steps.map((s) => JSON.stringify(s.action).match(/name":"([^"]+)/)?.[1]).join(" > ");

const fill = (state: string, name: string, goal = "log in") =>
  edge(state, state, { sideEffect: true, goal, ms: 20, action: edgeAction(name, "fill") });
function edgeAction(name: string, kind: "fill" | "click") {
  return { kind, target: { role: "textbox", name, locator: `loc-${name}` }, value: "%v%" } as const;
}

describe("RoutePlanner.plan attaches side-effect self-loops", () => {
  const login = () =>
    graphOf(
      fill("form", "Email"),
      fill("form", "Password"),
      edge("form", "form", { goal: "log in", sideEffect: false, ms: 5 }), // pure no-op loop: never replayed
      edge("form", "home", { goal: "log in", sideEffect: true }),
    );

  it("puts the fills (in learned order) in front of the step that leaves the state", async () => {
    const g = login();
    g.markGoalReached("log in", fp("home"));
    const route = await new RoutePlanner(g).plan(fp("form"), toGoal("log in"));
    expect(names(route)).toBe("Email > Password > form->home");
    expect(route?.expectedCostMs).toBeCloseTo(100 + 20 + 20, 5);
  });

  it("matches the goal through normalization, ignores other goals and non-self-loops", async () => {
    const g = graphOf(
      fill("form", "Email", "  Log   IN "),
      fill("form", "Coupon", "buy"),
      edge("form", "home", { goal: "log in" }),
    );
    g.markGoalReached("LOG in", fp("home"));
    const route = await new RoutePlanner(g).plan(fp("form"), toGoal("log in"));
    expect(names(route)).toBe("Email > form->home");
  });

  it("appends the loops of the target state, also when the route starts there", async () => {
    const g = graphOf(edge("home", "table", { goal: "sort" }), fill("table", "Due", "sort"));
    g.markGoalReached("sort", fp("table"));
    const planner = new RoutePlanner(g);
    expect(names(await planner.plan(fp("home"), toGoal("sort")))).toBe("home->table > Due");
    expect(names(await planner.plan(fp("table"), toGoal("sort")))).toBe("Due");
  });

  it("skips fills in front of a goto (the page is left anyway)", async () => {
    const goto = edge("form", "home", {
      action: { kind: "goto", url: "http://shop.test/home" },
      goal: "goto",
    });
    const g = graphOf(fill("form", "Email"), goto);
    g.markGoalReached("log in", fp("home"));
    const route = await new RoutePlanner(g).plan(fp("form"), toGoal("log in"));
    expect(route?.steps).toHaveLength(1);
  });

  it("planTo stays the bare shortest path", () => {
    const route = new RoutePlanner(login()).planTo(fp("form"), fp("home"));
    expect(route?.steps).toHaveLength(1);
  });
});

describe("RoutePlanner.plan with measured stats", () => {
  it("prefers the reliable long route once the short one failed in practice", async () => {
    const g = graphOf(
      edge("a", "z", { ms: 100, hits: 1 }),
      edge("a", "m", { ms: 300 }),
      edge("m", "z", { ms: 300 }),
    );
    g.markGoalReached("go", fp("z"));
    const planner = new RoutePlanner(g);
    expect(names(await planner.plan(fp("a"), toGoal("go")))).toBe("a->z");
    const [short] = g.outgoing(fp("a")).filter((t) => t.to.hash === "z");
    if (!short) throw new Error("edge missing");
    for (let i = 0; i < 4; i++) g.recordOutcome(key(short), fail());
    expect(names(await planner.plan(fp("a"), toGoal("go")))).toBe("a->m > m->z");
  });
});

function key(t: Parameters<typeof transitionKey>[0]): TransitionKey {
  return transitionKey(t);
}
function fail() {
  return { ok: false, durationMs: 0 };
}
