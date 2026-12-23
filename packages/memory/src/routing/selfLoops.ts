import {
  type Goal,
  type Route,
  type StateFingerprint,
  type Transition,
  normalizeGoalText,
  sameState,
  transitionKey,
} from "@desirepath/core";
import type { NavigationGraph } from "../graph/NavigationGraph.js";
import { type CostOptions, edgeCost } from "./costModel.js";

/** True when `edge` was learned for `goal` (both sides normalized, so stored text may differ in case/spacing). */
export function sameGoal(edge: Pick<Transition, "goal">, goal: string): boolean {
  return normalizeGoalText(edge.goal) === normalizeGoalText(goal);
}

/** A step that changes page state the fingerprint cannot see: fill, select, toggle, add-to-cart. */
function isSideEffectSelfLoop(t: Transition, goal: string): boolean {
  return t.sideEffect && sameState(t.from, t.to) && t.action.kind !== "goto" && sameGoal(t, goal);
}

/** Steps that leave the document (goto/back) make the state's pending form fills pointless. */
function leavesPage(step: Transition): boolean {
  return step.action.kind === "goto" || step.action.kind === "back";
}

/** The goal's self-loops that have to run while the page is in `state`, in the order they were learned. */
export function goalSelfLoops(
  state: StateFingerprint,
  goal: string,
  graph: NavigationGraph,
): readonly Transition[] {
  return graph.outgoing(state).filter((t) => isSideEffectSelfLoop(t, goal));
}

/**
 * Dijkstra shortest paths skip self-loops, but a fill, select, add-to-cart or a sort that only
 * reorders table cells is a self-loop the goal needs (docs/decisions/003-self-loops.md). This puts
 * the goal's recorded side-effect self-loops of every visited state in front of the step that leaves
 * it, and those of the final state at the end, in the order they were learned (graph.outgoing keeps
 * insertion order), and adds their cost to the route.
 */
export function attachSelfLoops(
  route: Route,
  graph: NavigationGraph,
  goal: Goal,
  costOptions: CostOptions = {},
): Route {
  const used = new Set(route.steps.map(transitionKey));
  const steps: Transition[] = [];
  let extraCost = 0;
  const attach = (state: StateFingerprint): void => {
    for (const loop of goalSelfLoops(state, goal, graph)) {
      const key = transitionKey(loop);
      if (used.has(key)) continue;
      used.add(key);
      steps.push(loop);
      extraCost += edgeCost(loop.cost, costOptions);
    }
  };
  for (const step of route.steps) {
    if (!leavesPage(step)) attach(step.from);
    steps.push(step);
  }
  attach(route.to);
  return { ...route, steps, expectedCostMs: route.expectedCostMs + extraCost };
}
