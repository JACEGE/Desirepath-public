import { type StateFingerprint, type Transition, transitionKey } from "@desirepath/core";
import type { GoalRoute } from "../graph/NavigationGraph.js";
import { eraseLoops } from "./eraseLoops.js";

/**
 * Turns the steps of a successful run into the route a replay follows; null when it could not be
 * replayed: nothing was done, or a field got a text that is not known outside that run.
 */
export function goalRoute(
  trace: readonly Transition[],
  known: {
    evidence: readonly string[];
    /** Where the run ended, if the page went on loading after the last step. */
    goalState?: StateFingerprint;
    urlOf: (state: StateFingerprint) => string | undefined;
  },
): GoalRoute | null {
  const steps = eraseLoops(trace);
  const last = steps.at(-1);
  if (!last || steps.some(typedUnknownText)) return null;
  const binding = steps.findIndex((t) => t.sideEffect || staysOnUrl(t, known.urlOf));
  return {
    state: known.goalState ?? last.to,
    steps: steps.map(transitionKey),
    free: binding < 0 ? steps.length : binding,
    evidence: [...known.evidence],
  };
}

function typedUnknownText({ action }: Transition): boolean {
  if (action.kind !== "fill" && action.kind !== "select") return false;
  return action.value === undefined && action.literal === undefined;
}

/**
 * A step that changed the page without leaving its URL may hold something only this document knows
 * (an open menu, but also an item in a list), which a goto to a later page would lose.
 */
function staysOnUrl(
  t: Transition,
  urlOf: (state: StateFingerprint) => string | undefined,
): boolean {
  return urlOf(t.from) === urlOf(t.to);
}
