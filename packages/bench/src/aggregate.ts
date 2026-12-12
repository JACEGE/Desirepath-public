import type { RunRecord, SystemId } from "./store/record.js";
import { summarize, type Summary } from "./stats.js";

export type Cell = {
  task: string;
  system: SystemId;
  run: 1 | 2;
  /** successes / runs */
  successes: number;
  runs: number;
  wallMs: Summary;
  llmCalls: Summary;
  jevCalls: Summary;
  inputTokens: Summary;
  outputTokens: Summary;
  costUsd: Summary;
  steps: Summary;
  failures: string[];
};

const col = (rs: readonly RunRecord[], f: (r: RunRecord) => number): Summary =>
  summarize(rs.map(f));

/** One cell per (task, system, run) over all repetitions. */
export function aggregate(records: readonly RunRecord[]): Cell[] {
  const groups = new Map<string, RunRecord[]>();
  for (const r of records) {
    const key = `${r.task}|${r.system}|${r.run}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()].map((rs) => {
    const first = rs[0] as RunRecord;
    return {
      task: first.task,
      system: first.system,
      run: first.run,
      successes: rs.filter((r) => r.success).length,
      runs: rs.length,
      wallMs: col(rs, (r) => r.wallMs),
      llmCalls: col(rs, (r) => r.llmCalls),
      jevCalls: col(rs, (r) => r.jevCalls),
      inputTokens: col(rs, (r) => r.inputTokens + r.cacheReadTokens + r.cacheWriteTokens),
      outputTokens: col(rs, (r) => r.outputTokens),
      costUsd: col(rs, (r) => r.costUsd),
      steps: col(rs, (r) => r.steps),
      failures: rs
        .filter((r) => !r.success)
        .map((r) => `rep ${r.rep}: ${r.failureReason ?? r.checkDetail}`),
    };
  });
}
