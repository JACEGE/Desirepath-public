import type { DecidedBy } from "@desirepath/core";

/** Minimum confidence a rung needs to be trusted; below it the cascade falls through. */
export type Thresholds = Record<DecidedBy, number>;

export const DEFAULT_THRESHOLDS: Thresholds = {
  graph: 1,
  /** PLAN rung 2: ranker confidence < 0.8 falls through to the LLM. */
  ranker: 0.8,
  llm: 0.5,
  vision: 0.5,
};
