import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { recordKey, RunRecordSchema, type RunRecord } from "./record.js";

/** Append-only JSON-lines store; a rerun resumes by skipping keys that are already there. */
export class RunStore {
  private readonly records: RunRecord[] = [];

  constructor(private readonly path: string) {
    mkdirSync(dirname(path), { recursive: true });
    if (!existsSync(path)) return;
    for (const line of readFileSync(path, "utf8").split("\n")) {
      if (line.trim() !== "") this.records.push(RunRecordSchema.parse(JSON.parse(line)));
    }
  }

  all(): readonly RunRecord[] {
    return this.records;
  }

  has(key: Pick<RunRecord, "task" | "system" | "rep" | "run">): boolean {
    const k = recordKey(key);
    return this.records.some((r) => recordKey(r) === k);
  }

  append(record: RunRecord): void {
    appendFileSync(this.path, `${JSON.stringify(record)}\n`);
    this.records.push(record);
  }
}
