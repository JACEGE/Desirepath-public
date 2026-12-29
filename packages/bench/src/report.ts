import { aggregate, type Cell } from "./aggregate.js";
import { phaseTable } from "./phaseReport.js";
import { repeatTable } from "./repeatReport.js";
import { COLD_ONLY, type RunRecord, type SystemId } from "./store/record.js";
import { median } from "./stats.js";
import type { Summary } from "./stats.js";

const NAMES: Record<SystemId, string> = {
  desirepath: "A desirepath",
  stagehand: "B Stagehand, no cache",
  "stagehand-cache": "C Stagehand + cacheDir",
  "stagehand-v4": "D Stagehand 4.5.0 tools, cold only",
  "stagehand-v4-tuned": "E Stagehand 4.5.0 tools, tuned, cold only",
};
const ORDER = Object.keys(NAMES) as SystemId[];

/** "cold"/"warm" suffix, only for systems that have both. */
const named = (system: SystemId, run: 1 | 2): string =>
  `${NAMES[system]}${COLD_ONLY.has(system) ? "" : run === 1 ? ", cold" : ", warm"}`;

const num = (x: number, digits = 0): string => (Number.isNaN(x) ? "-" : x.toFixed(digits));
/** "median [min-max]" */
const span = (s: Summary, digits = 0, scale = 1): string =>
  s.n === 0
    ? "-"
    : `${num(s.median / scale, digits)} [${num(s.min / scale, digits)}-${num(s.max / scale, digits)}]`;

const label = (c: Cell): string => named(c.system, c.run);

/** Markdown table for one task: one row per system and run. */
export function taskTable(cells: readonly Cell[]): string {
  const rows = [...cells].sort(
    (a, b) => ORDER.indexOf(a.system) - ORDER.indexOf(b.system) || a.run - b.run,
  );
  const head =
    "| System | Success | Wall s | LLM calls | Jev calls | Input tok | Output tok | Cost USD (median) | Steps |\n" +
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |\n";
  return (
    head +
    rows
      .map(
        (c) =>
          `| ${label(c)} | ${c.successes}/${c.runs} | ${span(c.wallMs, 1, 1000)} | ${span(c.llmCalls)} | ` +
          `${span(c.jevCalls)} | ${span(c.inputTokens)} | ${span(c.outputTokens)} | ` +
          `${num(c.costUsd.median, 4)} | ${span(c.steps)} |`,
      )
      .join("\n")
  );
}

/** Pooled over all tasks: success n/N, median wall time and total cost per system and run. */
export function overviewTable(records: readonly RunRecord[]): string {
  const rows: string[] = [];
  for (const system of ORDER) {
    for (const run of [1, 2] as const) {
      const rs = records.filter((r) => r.system === system && r.run === run);
      if (rs.length === 0) continue;
      const ok = rs.filter((r) => r.success).length;
      rows.push(
        `| ${named(system, run)} | ${ok}/${rs.length} | ` +
          `${num(median(rs.map((r) => r.wallMs)) / 1000, 1)} | ${num(median(rs.map((r) => r.llmCalls)))} | ` +
          `${num(
            rs.reduce((a, r) => a + r.costUsd, 0),
            3,
          )} |`,
      );
    }
  }
  return (
    "| System | Success (all tasks) | Median wall s | Median LLM calls | Total cost USD |\n" +
    "| --- | --- | --- | --- | --- |\n" +
    rows.join("\n")
  );
}

/** Who found the docs target first: median ms / LLM calls until the checker first passed. */
export function firstFoundTable(records: readonly RunRecord[]): string {
  const rows = ORDER.flatMap((system) => {
    const rs = records.filter(
      (r) => r.system === system && r.run === 1 && r.firstFoundMs !== undefined,
    );
    const all = records.filter((r) => r.system === system && r.run === 1);
    if (all.length === 0) return [];
    return [
      `| ${NAMES[system]} | ${rs.length}/${all.length} | ` +
        `${rs.length ? num(median(rs.map((r) => r.firstFoundMs ?? 0)) / 1000, 1) : "-"} | ` +
        `${rs.length ? num(median(rs.map((r) => r.llmCallsAtFound ?? 0))) : "-"} |`,
    ];
  });
  return (
    "| System (cold run) | Target ever visible | Median s to first visible | Median LLM calls by then |\n" +
    "| --- | --- | --- | --- |\n" +
    rows.join("\n")
  );
}

export function failureList(cells: readonly Cell[]): string {
  return cells
    .filter((c) => c.failures.length > 0)
    .map((c) => `- ${c.task} / ${label(c)}: ${c.failures.join("; ")}`)
    .join("\n");
}

/** Canvas/nested-frame side case: reported on its own, never part of the headline numbers. */
const SIDE_CASE = "nested-workspace";

/** Whole generated section (tables per task, overview, failures) for docs/benchmark.md. */
export function renderTables(records: readonly RunRecord[], tasks: readonly string[]): string {
  const cells = aggregate(records);
  const headline = records.filter((r) => r.task !== SIDE_CASE);
  const parts = [`### Overview (all tasks except ${SIDE_CASE})\n\n${overviewTable(headline)}\n`];
  const phases = phaseTable(headline);
  const lost = repeatTable(headline);
  if (lost) parts.push(`### Why repeats needed Haiku\n\n${lost}\n`);
  if (phases) parts.push(`### Where the seconds of desirepath go (mean per run)\n\n${phases}\n`);
  for (const id of tasks.filter((t) => t !== SIDE_CASE)) {
    const mine = cells.filter((c) => c.task === id);
    if (mine.length > 0) parts.push(`### ${id}\n\n${taskTable(mine)}\n`);
  }
  const docs = records.filter((r) => r.task === "docs-deep");
  if (docs.length > 0) parts.push(`### docs-deep: first visible\n\n${firstFoundTable(docs)}\n`);
  const side = cells.filter((c) => c.task === SIDE_CASE);
  if (side.length > 0) parts.push(`### Side case: ${SIDE_CASE}\n\n${taskTable(side)}\n`);
  parts.push(`### Failures\n\n${failureList(cells)}\n`);
  return parts.join("\n");
}
