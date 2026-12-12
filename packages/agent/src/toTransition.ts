import type { Goal, Transition } from "@desirepath/core";
import type { ResolvedAction } from "./ActionResolver.js";
import type { Observation } from "./StateObserver.js";

/** The graph edge a successfully executed step teaches (fresh stats: one hit). */
export function toTransition(args: {
  goal: Goal;
  from: Observation;
  to: Observation;
  resolved: ResolvedAction;
  outcome: { durationMs: number; sideEffect: boolean };
  decidedBy: Transition["decidedBy"];
}): Transition {
  return {
    from: args.from.state,
    goal: args.goal,
    action: args.resolved.action,
    to: args.to.state,
    sideEffect: args.outcome.sideEffect,
    requires: false,
    cost: { medianDurationMs: args.outcome.durationMs, successRate: 1 },
    stats: { hits: 1, failures: 0, lastSeen: new Date().toISOString() },
    decidedBy: args.decidedBy,
  };
}
