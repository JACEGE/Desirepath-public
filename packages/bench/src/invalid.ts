import type { RunRecord } from "./store/record.js";

/**
 * Smoke results that must not be counted (TASKS.md change log gives the story of each rule).
 * `file` is the results file the record came from.
 */
export function invalidReason(file: string, r: RunRecord): string | undefined {
  if (file !== "smoke.jsonl") return undefined;
  if (r.task === "tables") return "checker bug: read an empty Due column for every system";
  if (r.task === "iframe-editor" && r.system !== "desirepath") {
    return "checker bug: rejected /tinymce, the identical editor page the agent had opened";
  }
  if (r.system === "desirepath" && (r.task === "todomvc" || r.task === "toolshop")) {
    return "start page handed over before the SPA rendered (rerun in smoke2.jsonl)";
  }
  return undefined;
}

export type Split = { valid: RunRecord[]; invalid: { record: RunRecord; reason: string }[] };

export function splitInvalid(files: Readonly<Record<string, readonly RunRecord[]>>): Split {
  const out: Split = { valid: [], invalid: [] };
  for (const [file, records] of Object.entries(files)) {
    for (const record of records) {
      const reason = invalidReason(file, record);
      if (reason) out.invalid.push({ record, reason });
      else out.valid.push(record);
    }
  }
  return out;
}
