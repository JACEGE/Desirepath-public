import { describe, expect, it } from "vitest";
import { splitInvalid } from "./invalid.js";
import type { RunRecord } from "./store/record.js";

const rec = (task: string, system: RunRecord["system"]): RunRecord => ({
  task,
  system,
  rep: 1,
  run: 1,
  success: false,
  checkDetail: "",
  claimedDone: false,
  wallMs: 1,
  llmCalls: 0,
  jevCalls: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costUsd: 0,
  estimatedCalls: 0,
  steps: 0,
  reason: "",
  finalUrl: "",
  finishedAt: "",
});

describe("splitInvalid", () => {
  it("drops the known-bad smoke cells and keeps the rest", () => {
    const s = splitInvalid({
      "smoke.jsonl": [
        rec("tables", "desirepath"),
        rec("iframe-editor", "stagehand"),
        rec("iframe-editor", "desirepath"),
        rec("todomvc", "desirepath"),
        rec("todomvc", "stagehand"),
      ],
      "smoke2.jsonl": [rec("todomvc", "desirepath"), rec("tables", "desirepath")],
    });
    expect(s.invalid.map((i) => `${i.record.task}/${i.record.system}`)).toEqual([
      "tables/desirepath",
      "iframe-editor/stagehand",
      "todomvc/desirepath",
    ]);
    expect(s.valid).toHaveLength(4);
  });
});
