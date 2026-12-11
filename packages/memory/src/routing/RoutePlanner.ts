import type {
  Goal,
  Route,
  RoutePlanner as RoutePlannerPort,
  StateFingerprint,
  Transition,
} from "@desirepath/core";
import type { NavigationGraph } from "../graph/NavigationGraph.js";
import { stateKey } from "../graph/stateKey.js";
import { type CostOptions, edgeCost } from "./costModel.js";
import { MinHeap } from "./MinHeap.js";
import { attachSelfLoops } from "./selfLoops.js";

const MAX_REQUIRED = 20;

type Node = { state: StateFingerprint; mask: number };
type Prev = { id: string; edge: Transition };

/**
 * Dijkstra over a NavigationGraph with cost = edgeCost(t).
 *
 * Goal -> target mapping: `plan(from, goal)` routes to the cheapest state that
 * was recorded as a terminal state of `goal` (graph.markGoalReached/markGoalRun).
 * No recorded target means null.
 *
 * `requires` semantics: a recorded goal run lists the states it had to pass
 * (targets of its `requires` edges, e.g. "logged in"). The planner searches the
 * product space (state, set of required states visited) and only accepts a
 * target once every required state was visited on this route, so a faster
 * route that skips the precondition is never chosen. Starting in a required
 * state counts as visiting it. A start state that is already beyond the
 * precondition but is not that state itself will thus route through it again
 * (or yield null so the caller falls back to the ranker).
 *
 * Self-loops: the shortest path never contains them, so `plan` attaches the goal's side-effect
 * self-loops (fills, selects, add-to-cart) of each visited state to the chosen route (see selfLoops.ts).
 * `planTo` returns the bare shortest path.
 */
export class RoutePlanner implements RoutePlannerPort {
  constructor(
    private readonly graph: NavigationGraph,
    private readonly costOptions: CostOptions = {},
  ) {}

  async plan(from: StateFingerprint, goal: Goal): Promise<Route | null> {
    let best: Route | null = null;
    for (const target of this.graph.goalTargets(goal)) {
      const route = this.planTo(from, target.state, target.requiredStates);
      if (route && (!best || route.expectedCostMs < best.expectedCostMs)) best = route;
    }
    return best && attachSelfLoops(best, this.graph, goal, this.costOptions);
  }

  /** Cheapest route from `from` to `to` passing through all `requiredStates`; null if none. */
  planTo(
    from: StateFingerprint,
    to: StateFingerprint,
    requiredStates: readonly StateFingerprint[] = [],
  ): Route | null {
    const required = requiredStates.slice(0, MAX_REQUIRED).map(stateKey);
    const full = 2 ** required.length - 1;
    const maskAt = (state: StateFingerprint, mask: number): number => {
      const i = required.indexOf(stateKey(state));
      return i < 0 ? mask : mask | (1 << i);
    };
    const idOf = (n: Node): string => `${stateKey(n.state)}#${n.mask}`;

    const start: Node = { state: from, mask: maskAt(from, 0) };
    const dist = new Map<string, number>([[idOf(start), 0]]);
    const prev = new Map<string, Prev>();
    const done = new Set<string>();
    const heap = new MinHeap<Node>();
    heap.push(0, start);
    const targetKey = stateKey(to);

    for (let top = heap.pop(); top; top = heap.pop()) {
      const node = top.value;
      const id = idOf(node);
      if (done.has(id)) continue;
      done.add(id);
      if (stateKey(node.state) === targetKey && node.mask === full) {
        return buildRoute({ from, to }, { id, cost: top.priority }, prev);
      }
      for (const edge of this.graph.outgoing(node.state)) {
        const next: Node = { state: edge.to, mask: maskAt(edge.to, node.mask) };
        const nextId = idOf(next);
        const d = top.priority + edgeCost(edge.cost, this.costOptions);
        if (d < (dist.get(nextId) ?? Infinity)) {
          dist.set(nextId, d);
          prev.set(nextId, { id, edge });
          heap.push(d, next);
        }
      }
    }
    return null;
  }
}

/** Walks the predecessor chain back from the end node to rebuild the step list. */
function buildRoute(
  ends: { from: StateFingerprint; to: StateFingerprint },
  end: { id: string; cost: number },
  prev: ReadonlyMap<string, Prev>,
): Route {
  const steps: Transition[] = [];
  for (let p = prev.get(end.id); p; p = prev.get(p.id)) steps.push(p.edge);
  steps.reverse();
  return { ...ends, steps, expectedCostMs: end.cost };
}
