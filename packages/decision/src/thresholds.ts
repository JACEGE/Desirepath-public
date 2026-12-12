import type { DecidedBy } from "@desirepath/core";

/** Minimum confidence a rung needs to be trusted; below it the cascade falls through. */
export type Thresholds = Record<DecidedBy, number>;

export const DEFAULT_THRESHOLDS: Thresholds = {
  graph: 1,
  /** PLAN rung 2: ranker confidence < 0.8 falls through to the LLM. */
  ranker: 0.8,
  /**
   * Was 0.5. Live run: "log in" behind a cookie dialog, Haiku reported 0.35 for the (correct) dismiss
   * button because that step does not log in by itself. The prompt now defines confidence as "moves
   * toward the goal"; 0.4 additionally tolerates the residual under-reporting of necessary
   * intermediate steps. Wrong picks are still caught by the loop guard (no effect -> blocked).
   */
  llm: 0.4,
  /**
   * Last rung, so falling through means failing the run. Self-reported confidence on a marked
   * screenshot is poorly calibrated (Haiku answered 0.35 for the right control), and a wrong click
   * is caught by state verification (no effect -> blocked, stalled -> stop), so be permissive.
   */
  vision: 0.3,
};
