import { describe, expect, it } from "vitest";
import { phaseTable } from "./phaseReport.js";
import type { RunRecord } from "./store/record.js";

const record = (run: 1 | 2, wallMs: number, phaseMs?: Record<string, number>): RunRecord => ({
  task: "t",
  system: "desirepath",
  rep: 1,
  run,
  success: true,
  checkDetail: "",
  claimedDone: true,
  wallMs,
  llmCalls: 0,
  jevCalls: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costUsd: 0,
  estimatedCalls: 0,
  steps: 1,
  reason: "",
  finalUrl: "",
  finishedAt: "",
  ...(phaseMs ? { phaseMs } : {}),
});

describe("phaseTable", () => {
  it("shows the mean time per phase and what belongs to none", () => {
    const table = phaseTable([
      record(1, 3000, { planner: 1500, act: 200, settle: 800 }),
      record(1, 5000, { planner: 2500, act: 400, settle: 1200, jev: 200 }),
      record(2, 900, { act: 300, look: 100 }),
      record(1, 9000),
    ]);
    expect(table?.split("\n").slice(2)).toEqual([
      "| first runs (2) | 2.00 | 0.10 | 0.00 | 0.30 | 1.00 | 0.00 | 0.60 | 4.00 |",
      "| repeats (1) | 0.00 | 0.00 | 0.00 | 0.30 | 0.00 | 0.10 | 0.50 | 0.90 |",
    ]);
  });

  it("is left out when no run has the measurement", () => {
    expect(phaseTable([record(1, 3000)])).toBeUndefined();
  });
});
