import { describe, expect, it } from "vitest";
import { renderTables } from "./report.js";
import { RunRecordSchema, type RunRecord } from "./store/record.js";

const rec = (over: Partial<RunRecord>): RunRecord => ({
  task: "t",
  system: "desirepath",
  rep: 1,
  run: 1,
  success: true,
  checkDetail: "ok",
  claimedDone: true,
  wallMs: 2000,
  llmCalls: 4,
  jevCalls: 2,
  inputTokens: 1000,
  outputTokens: 50,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costUsd: 0.002,
  estimatedCalls: 0,
  steps: 5,
  reason: "r",
  finalUrl: "u",
  finishedAt: "x",
  ...over,
});

describe("renderTables", () => {
  it("shows success as n/N, median with range, and failure causes", () => {
    const md = renderTables(
      [
        rec({ rep: 1, wallMs: 1000 }),
        rec({ rep: 2, wallMs: 5000, success: false, failureReason: "stuck on step 3" }),
        rec({ rep: 3, wallMs: 3000 }),
      ],
      ["t"],
    );
    expect(md).toContain("2/3");
    expect(md).toContain("3.0 [1.0-5.0]");
    expect(md).toContain("- t / A desirepath, cold: rep 2: stuck on step 3");
  });
  it("keeps the two Stagehand v4 loops apart, as cold only, and rejects a warm record for them", () => {
    const v4 = rec({ system: "stagehand-v4" });
    const tuned = rec({ system: "stagehand-v4-tuned", success: false });
    const md = renderTables([tuned, v4], ["t"]);
    expect(md).toContain("| D Stagehand 4.5.0 tools, cold only | 1/1 |");
    expect(md).toContain("| E Stagehand 4.5.0 tools, tuned, cold only | 0/1 |");
    for (const record of [v4, tuned]) {
      expect(RunRecordSchema.safeParse(record).success).toBe(true);
      expect(RunRecordSchema.safeParse({ ...record, run: 2 }).success).toBe(false);
    }
  });
  it("adds the first-visible table for docs-deep", () => {
    const md = renderTables(
      [rec({ task: "docs-deep", firstFoundMs: 8000, llmCallsAtFound: 3 })],
      ["docs-deep"],
    );
    expect(md).toContain("docs-deep: first visible");
    expect(md).toContain("| A desirepath | 1/1 | 8.0 | 3 |");
  });
});
