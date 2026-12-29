import {
  type Goal,
  type Route,
  type RoutePlanner as RoutePlannerPort,
  type StateFingerprint,
  type Transition,
  transitionKey,
} from "@desirepath/core";
import type { GoalRoute, NavigationGraph } from "../graph/NavigationGraph.js";
import { stateKey } from "../graph/stateKey.js";
import { type CostOptions, edgeCost } from "./costModel.js";
import { MinHeap } from "./MinHeap.js";

type Prev = { from: string; edge: Transition };
type EdgeFilter = (edge: Transition) => boolean;

/** A way to a goal; from step `free` on, its steps are those of the recorded `goalRoute`. */
export type PlannedRoute = Route & { goalRoute: GoalRoute; free: number };

const pure: EdgeFilter = (t) => !t.sideEffect;
/** Neither changes anything nor replaces the document, which would lose what was typed into it. */
const inDocument: EdgeFilter = (t) =>
  pure(t) && t.action.kind !== "goto" && t.action.kind !== "back";

/**
 * Finds the cheapest way to a goal, with cost = edgeCost(t).
 *
 * A goal is completed by recorded routes, not by being in some state: the same page can be reached
 * without having added anything to the cart. So only the leading steps of a route that did nothing
 * but navigate are replaced by the shortest path (Dijkstra, goto shortcuts included); from the first
 * step that changed something on, the recorded steps are kept as they are.
 */
export class RoutePlanner implements RoutePlannerPort {
  constructor(
    private readonly graph: NavigationGraph,
    private readonly costOptions: CostOptions = {},
    /** Ways nobody has walked yet: see shortcutsIn. */
    private readonly shortcuts: (from: StateFingerprint) => Transition[] = () => [],
  ) {}

  async plan(from: StateFingerprint, goal: Goal): Promise<PlannedRoute | null> {
    let best: PlannedRoute | null = null;
    for (const goalRoute of this.graph.goalRoutes(goal)) {
      for (const route of [this.shortened(from, goalRoute), this.recorded(from, goalRoute)]) {
        if (route && (!best || route.expectedCostMs < best.expectedCostMs)) best = route;
      }
    }
    return best;
  }

  /** The way back onto the not yet done `steps` of a route that already changed something. */
  rejoin(from: StateFingerprint, steps: readonly Transition[]): Transition[] | null {
    const next = steps[0];
    const way = next && this.planTo(from, next.from, inDocument);
    return way ? [...way.steps, ...steps] : null;
  }

  /** Cheapest path from `from` to `to`; null if there is none. */
  planTo(
    from: StateFingerprint,
    to: StateFingerprint,
    usable: EdgeFilter = () => true,
  ): Route | null {
    const start = stateKey(from);
    const end = stateKey(to);
    const dist = new Map<string, number>([[start, 0]]);
    const prev = new Map<string, Prev>();
    const done = new Set<string>();
    const heap = new MinHeap<StateFingerprint>();
    heap.push(0, from);
    for (let top = heap.pop(); top; top = heap.pop()) {
      const key = stateKey(top.value);
      if (done.has(key)) continue;
      done.add(key);
      if (key === end) return { from, to, steps: pathTo(end, prev), expectedCostMs: top.priority };
      for (const edge of this.leaving(top.value, key === start).filter(usable)) {
        const next = stateKey(edge.to);
        const cost = top.priority + edgeCost(edge.cost, this.costOptions);
        if (cost < (dist.get(next) ?? Infinity)) {
          dist.set(next, cost);
          prev.set(next, { from: key, edge });
          heap.push(cost, edge.to);
        }
      }
    }
    return null;
  }

  private leaving(state: StateFingerprint, isStart: boolean): Transition[] {
    const walked = this.graph.outgoing(state);
    if (!isStart) return walked;
    const isNew = (edge: Transition) => this.graph.get(transitionKey(edge)) === undefined;
    return [...walked, ...this.shortcuts(state).filter(isNew)];
  }

  /** The shortest way to the first step that matters, then the recorded rest. */
  private shortened(from: StateFingerprint, goalRoute: GoalRoute): PlannedRoute | null {
    const rest = this.edges(goalRoute, goalRoute.free);
    const way = rest && this.planTo(from, rest[0]?.from ?? goalRoute.state, pure);
    if (!way) return null;
    return this.route({ from, goalRoute, steps: [...way.steps, ...rest], free: way.steps.length });
  }

  /** The recorded steps from where the page is, for a run whose pages changed on their own in between. */
  private recorded(from: StateFingerprint, goalRoute: GoalRoute): PlannedRoute | null {
    const steps = this.edges(goalRoute, 0);
    const at = steps?.findIndex((t) => stateKey(t.from) === stateKey(from)) ?? -1;
    if (!steps || at < 0 || at > goalRoute.free) return null;
    return this.route({ from, goalRoute, steps: steps.slice(at), free: goalRoute.free - at });
  }

  private route(plan: Pick<PlannedRoute, "from" | "goalRoute" | "steps" | "free">): PlannedRoute {
    const costs = plan.steps.map((t) => edgeCost(t.cost, this.costOptions));
    return {
      ...plan,
      to: plan.goalRoute.state,
      expectedCostMs: costs.reduce((sum, cost) => sum + cost, 0),
    };
  }

  /** The route's edges from step `start` on; null when the graph lost one. */
  private edges(route: GoalRoute, start: number): Transition[] | null {
    const edges = route.steps.slice(start).map((key) => this.graph.get(key));
    const known = edges.filter((t) => t !== undefined);
    return known.length === edges.length ? known : null;
  }
}

/** Walks the predecessor chain back from the end node. */
function pathTo(end: string, prev: ReadonlyMap<string, Prev>): Transition[] {
  const steps: Transition[] = [];
  for (let p = prev.get(end); p; p = prev.get(p.from)) steps.push(p.edge);
  return steps.reverse();
}
