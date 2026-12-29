import type { RunRecord } from "./store/record.js";

/** Why repeats needed the planner, most frequent reason first; undefined when none did or no run tells. */
export function repeatTable(records: readonly RunRecord[]): string | undefined {
  const lessonOf = ({ task, system, rep }: RunRecord) =>
    records.find((r) => r.run === 1 && r.task === task && r.system === system && r.rep === rep);
  const tasks = new Map<string, string[]>();
  for (const repeat of records.filter((r) => r.run === 2 && r.llmCalls > 0 && r.repeat)) {
    const notKept = lessonOf(repeat)?.repeat?.notKept;
    const why = notKept ? `not learned: ${notKept}` : `stopped: ${repeat.repeat?.stopped ?? "?"}`;
    tasks.set(why, [...(tasks.get(why) ?? []), repeat.task]);
  }
  if (tasks.size === 0) return undefined;
  const rows = [...tasks]
    .sort(([, a], [, b]) => b.length - a.length)
    .map(([why, names]) => `| ${names.length} | ${why} | ${[...new Set(names)].join(", ")} |`);
  return ["| Repeats | Why they needed Haiku | Tasks |", "| --- | --- | --- |", ...rows].join("\n");
}
