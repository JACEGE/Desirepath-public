import { type DecisionRecord, DecisionRecordSchema } from "@desirepath/core";
import type { DecisionRecorder } from "./DecisionRecorder.js";

/** In-memory recorder, handy in tests. */
export class MemoryDecisionRecorder implements DecisionRecorder {
  readonly records: DecisionRecord[] = [];

  async record(record: DecisionRecord): Promise<void> {
    this.records.push(DecisionRecordSchema.parse(record));
  }
}
