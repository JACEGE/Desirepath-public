import { type Goal, type Transition, sameState } from "@desirepath/core";
import type { ResolvedAction } from "./ActionResolver.js";
import type { Observation } from "./StateObserver.js";

/**
 * The fingerprint stayed but the visible text did not: a sort or filter that only changes cells.
 * Such a self-loop must survive loop erasure and be replayed. A clock can fake it, which costs one
 * extra replayed step and never fails a replay (the text is not compared there).
 */
function changedContent(from: Observation, to: Observation): boolean {
  if (!from.page || !to.page) return false;
  return sameState(from.state, to.state) && from.page.digest !== to.page.digest;
}

/** The graph edge a successfully executed step teaches (fresh stats: one hit). */
export function toTransition(args: {
  goal: Goal;
  from: Observation;
  to: Observation;
  resolved: Pick<ResolvedAction, "action">;
  outcome: { durationMs: number; sideEffect: boolean };
  decidedBy: Transition["decidedBy"];
}): Transition {
  return {
    from: args.from.state,
    goal: args.goal,
    action: args.resolved.action,
    to: args.to.state,
    sideEffect: args.outcome.sideEffect || changedContent(args.from, args.to),
    requires: false,
    cost: { medianDurationMs: args.outcome.durationMs, successRate: 1 },
    stats: { hits: 1, failures: 0, lastSeen: new Date().toISOString() },
    decidedBy: args.decidedBy,
  };
}
