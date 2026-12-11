import type { Transition } from "@desirepath/core";

export const DEFAULT_LAMBDA_MS = 2000;
export const MIN_SUCCESS_RATE = 0.01;

export type CostOptions = { lambda?: number; epsilon?: number };

/**
 * cost = medianDurationMs + lambda * (-log(successRate)); successRate is
 * clamped to [epsilon, 1] so failing edges are very expensive but finite.
 */
export function edgeCost(
  cost: Pick<Transition["cost"], "medianDurationMs" | "successRate">,
  { lambda = DEFAULT_LAMBDA_MS, epsilon = MIN_SUCCESS_RATE }: CostOptions = {},
): number {
  const rate = Math.min(1, Math.max(epsilon, cost.successRate));
  return Math.max(0, cost.medianDurationMs) + lambda * -Math.log(rate);
}
