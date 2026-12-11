import type { Transition } from "@desirepath/core";
import { median, pushDuration } from "./rollingMedian.js";

export type Outcome = { ok: boolean; durationMs: number };

/**
 * Applies a replay outcome: bumps hits/failures, recomputes successRate as
 * hits/(hits+failures), and (successful runs only, timeouts would skew it)
 * pushes the duration into the rolling window and recomputes the median.
 */
export function applyOutcome(
  t: Transition,
  durations: readonly number[],
  outcome: Outcome,
  now: Date = new Date(),
): { transition: Transition; durations: number[] } {
  const hits = t.stats.hits + (outcome.ok ? 1 : 0);
  const failures = t.stats.failures + (outcome.ok ? 0 : 1);
  const nextDurations = outcome.ok ? pushDuration(durations, outcome.durationMs) : [...durations];
  return {
    durations: nextDurations,
    transition: {
      ...t,
      stats: { hits, failures, lastSeen: now.toISOString() },
      cost: {
        medianDurationMs:
          nextDurations.length > 0 ? median(nextDurations) : t.cost.medianDurationMs,
        successRate: hits / (hits + failures),
      },
    },
  };
}
