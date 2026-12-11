import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { type DecisionRecord, DecisionRecordSchema } from "@desirepath/core";
import type { DecisionRecorder } from "./DecisionRecorder.js";

/** Appends one validated JSON object per line. */
export class JsonlDecisionRecorder implements DecisionRecorder {
  constructor(private readonly path: string) {}

  async record(record: DecisionRecord): Promise<void> {
    const line = JSON.stringify(DecisionRecordSchema.parse(record));
    await mkdir(dirname(this.path), { recursive: true });
    await appendFile(this.path, `${line}\n`, "utf8");
  }
}
