import type { DecisionRecord } from "@desirepath/core";

/** Sink for ranker training data (PLAN rule 2: every LLM decision is stored). */
export interface DecisionRecorder {
  record(record: DecisionRecord): Promise<void>;
}
