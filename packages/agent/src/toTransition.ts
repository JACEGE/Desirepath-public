import { type Goal, type Transition, sameState } from "@desirepath/core";
import type { ResolvedAction } from "./ActionResolver.js";
import { leftMark } from "./pageChange.js";
import type { Observation } from "./StateObserver.js";

/**
 * The fingerprint stayed but something else did not: cells that a sort reordered, a tab that is
 * selected now, a drawing. Such a self-loop must survive loop erasure and be replayed.
 */
const changedContent = (from: Observation, to: Observation): boolean =>
  sameState(from.state, to.state) && leftMark(from, to);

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
