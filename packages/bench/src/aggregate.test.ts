import { describe, expect, it } from "vitest";
import { aggregate } from "./aggregate.js";
import { RunStore } from "./store/RunStore.js";
import type { RunRecord } from "./store/record.js";
import { median, summarize } from "./stats.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const rec = (over: Partial<RunRecord>): RunRecord => ({
  task: "t",
  system: "desirepath",
  rep: 1,
  run: 1,
  success: true,
  checkDetail: "ok",
  claimedDone: true,
  wallMs: 1000,
  llmCalls: 3,
  jevCalls: 1,
  inputTokens: 100,
  outputTokens: 10,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costUsd: 0.01,
  estimatedCalls: 0,
  steps: 4,
  reason: "goal reached",
  finalUrl: "u",
  finishedAt: "2026-12-12T00:00:00Z",
  ...over,
});

describe("stats", () => {
  it("median handles odd, even and empty", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNaN();
  });
  it("summarize gives n, median, range and mean", () => {
    expect(summarize([1, 2, 9])).toEqual({ n: 3, median: 2, min: 1, max: 9, mean: 4 });
  });
});

describe("aggregate", () => {
  it("groups by task, system and run; counts successes and lists failure causes", () => {
    const cells = aggregate([
      rec({ rep: 1, wallMs: 1000 }),
      rec({ rep: 2, wallMs: 3000, success: false, failureReason: "stuck" }),
      rec({ rep: 3, wallMs: 2000 }),
      rec({ rep: 1, run: 2, wallMs: 100 }),
      rec({ system: "stagehand", rep: 1 }),
    ]);
    expect(cells).toHaveLength(3);
    const cold = cells.find((c) => c.system === "desirepath" && c.run === 1);
    expect(cold).toMatchObject({ successes: 2, runs: 3 });
    expect(cold?.wallMs).toMatchObject({ median: 2000, min: 1000, max: 3000 });
    expect(cold?.failures).toEqual(["rep 2: stuck"]);
    expect(cells.find((c) => c.run === 2)?.wallMs.median).toBe(100);
  });
  it("counts cache tokens as input", () => {
    const [c] = aggregate([rec({ inputTokens: 10, cacheReadTokens: 5, cacheWriteTokens: 1 })]);
    expect(c?.inputTokens.median).toBe(16);
  });
});

describe("RunStore", () => {
  it("resumes: reloads records and knows which keys exist", () => {
    const path = join(mkdtempSync(join(tmpdir(), "bench-store-")), "runs.jsonl");
    const a = new RunStore(path);
    a.append(rec({ rep: 2 }));
    const b = new RunStore(path);
    expect(b.all()).toHaveLength(1);
    expect(b.has({ task: "t", system: "desirepath", rep: 2, run: 1 })).toBe(true);
    expect(b.has({ task: "t", system: "desirepath", rep: 2, run: 2 })).toBe(false);
  });
});
