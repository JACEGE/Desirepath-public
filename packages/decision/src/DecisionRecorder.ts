import type { DecisionRecord } from "@desirepath/core";

/** Sink for ranker training data. */
export interface DecisionRecorder {
  record(record: DecisionRecord): Promise<void>;
}
