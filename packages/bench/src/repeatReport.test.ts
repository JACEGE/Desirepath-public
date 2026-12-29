import { describe, expect, it } from "vitest";
import { repeatTable } from "./repeatReport.js";
import type { RunRecord } from "./store/record.js";

const record = (
  task: string,
  run: 1 | 2,
  llmCalls: number,
  repeat?: RunRecord["repeat"],
): RunRecord => ({
  task,
  system: "desirepath",
  rep: 1,
  run,
  success: true,
  checkDetail: "",
  claimedDone: true,
  wallMs: 1000,
  llmCalls,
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
  ...(repeat ? { repeat } : {}),
});

describe("repeatTable", () => {
  it("names the cause: what was not learned, else what stopped the repeat", () => {
    const table = repeatTable([
      record("form", 1, 3, { stopped: "no known route from here", notKept: "typed" }),
      record("form", 2, 2, { stopped: "no known route from here" }),
      record("shop", 1, 3, { stopped: "no known route from here" }),
      record("shop", 2, 1, { stopped: "in doubt" }),
      record("list", 1, 3, {}),
      record("list", 2, 1, { stopped: "in doubt" }),
      record("login", 1, 2, {}),
      record("login", 2, 0, {}),
    ]);
    expect(table?.split("\n").slice(2)).toEqual([
      "| 2 | stopped: in doubt | shop, list |",
      "| 1 | not learned: typed | form |",
    ]);
  });

  it("is left out when every repeat ran alone", () => {
    expect(repeatTable([record("login", 1, 2, {}), record("login", 2, 0, {})])).toBeUndefined();
  });
});
