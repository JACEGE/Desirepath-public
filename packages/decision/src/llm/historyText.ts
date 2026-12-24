import type { Candidate, CandidateStatus, HistoryEntry } from "@desirepath/core";

const LABELS: ReadonlyArray<readonly [keyof CandidateStatus, boolean, string]> = [
  ["filled", true, "filled"],
  ["filled", false, "empty"],
  ["hasSelection", true, "has selection"],
  ["checked", true, "checked"],
  ["checked", false, "unchecked"],
  ["selected", true, "selected"],
  ["expanded", true, "expanded"],
  ["expanded", false, "collapsed"],
  ["disabled", true, "disabled"],
];

/** State flags of a candidate as short words ("filled", "checked", ...). Never any values. */
export function statusLabels(status: CandidateStatus | undefined): string[] {
  if (!status) return [];
  return LABELS.filter(([key, value]) => status[key] === value).map(([, , label]) => label);
}

const VERBS = {
  click: "clicked",
  fill: "filled",
  select: "selected in",
  press: "pressed Enter in",
} as const;

/** What a fill or select put in: the variable's placeholder, else the literal text. */
function typedText(e: HistoryEntry): string {
  if (e.placeholder) return ` with ${e.placeholder}`;
  return e.text === undefined ? "" : ` with ${JSON.stringify(e.text)}`;
}

export function describeEntry(e: HistoryEntry): string {
  const typed = typedText(e);
  const target = e.at
    ? `${e.label ? `${JSON.stringify(e.label)} ` : "element "}at ${e.at}`
    : `${e.role} ${JSON.stringify(e.name)}${e.context ? ` in ${JSON.stringify(e.context)}` : ""}`;
  const what = e.kind === "click" ? `clicked ${target}` : `${VERBS[e.kind]} ${target}${typed}`;
  return `${what} -> ${e.now ? `now ${e.now}` : e.outcome}${e.why === undefined ? "" : `: ${e.why}`}`;
}

/** "Steps done so far:" block (empty string without history). */
export function historyText(history: readonly HistoryEntry[] | undefined): string {
  if (!history || history.length === 0) return "";
  const lines = history.map((entry, index) => `${index + 1}. ${describeEntry(entry)}`);
  return `Steps done so far (oldest first; do not repeat a step that already worked):\n${lines.join("\n")}\n`;
}

export function describeStatus(c: Candidate): string {
  const labels = statusLabels(c.status);
  return labels.length === 0 ? "" : ` | ${labels.join(",")}`;
}
