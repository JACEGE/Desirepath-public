import type { RunRecord } from "./store/record.js";

const NAMES = {
  planner: "Haiku",
  jev: "Jev",
  proof: "final check",
  act: "acting",
  settle: "page settling",
  look: "looking",
} as const;
const PHASES = Object.keys(NAMES) as (keyof typeof NAMES)[];

const seconds = (ms: number): string => (ms / 1000).toFixed(2);

/** What the runs of desirepath waited for, mean seconds per run; undefined when no run tells. */
export function phaseTable(records: readonly RunRecord[]): string | undefined {
  const rows = ([1, 2] as const).flatMap((run) => {
    const runs = records.filter((r) => r.run === run && r.phaseMs !== undefined);
    if (runs.length === 0) return [];
    const mean = (of: (r: RunRecord) => number) =>
      runs.reduce((sum, r) => sum + of(r), 0) / runs.length;
    const spent = PHASES.map((phase) => mean((r) => r.phaseMs?.[phase] ?? 0));
    const wall = mean((r) => r.wallMs);
    const rest = wall - spent.reduce((a, b) => a + b, 0);
    const cells = [...spent, rest, wall].map(seconds).join(" | ");
    return [`| ${run === 1 ? "first runs" : "repeats"} (${runs.length}) | ${cells} |`];
  });
  if (rows.length === 0) return undefined;
  const head = ["", ...PHASES.map((phase) => NAMES[phase]), "rest", "whole run"];
  return [`| ${head.join(" | ")} |`, `|${" --- |".repeat(head.length)}`, ...rows].join("\n");
}
