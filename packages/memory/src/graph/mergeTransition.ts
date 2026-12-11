import type { Transition } from "@desirepath/core";
import { median, pushDuration } from "./rollingMedian.js";

function later(a: string, b: string): string {
  return Date.parse(a) >= Date.parse(b) || Number.isNaN(Date.parse(b)) ? a : b;
}

/**
 * Merges a re-observation of the same edge (same transitionKey) into the
 * stored one. `incoming` stats are deltas and are added. Flags are sticky
 * (sideEffect/requires OR-ed: never forget a hazard), cost median is
 * hit-weighted, successRate is recomputed from the summed counts.
 */
export function mergeTransition(existing: Transition, incoming: Transition): Transition {
  const hits = existing.stats.hits + incoming.stats.hits;
  const failures = existing.stats.failures + incoming.stats.failures;
  const wa = Math.max(existing.stats.hits, 1);
  const wb = Math.max(incoming.stats.hits, 1);
  const total = hits + failures;
  return {
    ...incoming,
    sideEffect: existing.sideEffect || incoming.sideEffect,
    requires: existing.requires || incoming.requires,
    stats: { hits, failures, lastSeen: later(existing.stats.lastSeen, incoming.stats.lastSeen) },
    cost: {
      medianDurationMs:
        (existing.cost.medianDurationMs * wa + incoming.cost.medianDurationMs * wb) / (wa + wb),
      successRate:
        total > 0 ? hits / total : Math.max(existing.cost.successRate, incoming.cost.successRate),
    },
  };
}

/** Duration window of a first observation (an unmeasured edge has none). */
export function initialDurations(t: Transition): number[] {
  return t.cost.medianDurationMs > 0 ? [t.cost.medianDurationMs] : [];
}

/**
 * mergeTransition plus the rolling duration window: the incoming duration (if
 * measured) joins the window and the merged median is recomputed from it.
 */
export function mergeObserved(
  existing: { transition: Transition; durations: readonly number[] },
  incoming: Transition,
): { transition: Transition; durations: number[] } {
  const merged = mergeTransition(existing.transition, incoming);
  const durations =
    incoming.cost.medianDurationMs > 0
      ? pushDuration(existing.durations, incoming.cost.medianDurationMs)
      : [...existing.durations];
  if (durations.length === 0) return { transition: merged, durations };
  const cost = { ...merged.cost, medianDurationMs: median(durations) };
  return { transition: { ...merged, cost }, durations };
}
