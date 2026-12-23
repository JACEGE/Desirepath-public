import type { Candidate, DoneProof, HistoryEntry, PageEvidence } from "@desirepath/core";
import type { Seen } from "../../done/partEvidence.js";
import type { Shown } from "../../done/shown.js";

type PageOf = Partial<PageEvidence> & { controls?: Shown["candidates"] };

/** A finished run as the claim check sees it, and the proof a planner gave for it. */
export type ClaimCase = {
  name: string;
  task: string;
  start: string | PageOf;
  /** The final page's address as it was when the run came there; absent = the run never left `start`. */
  arrived?: string | PageOf;
  now: string | PageOf;
  steps: readonly HistoryEntry[];
  /** `PART | PROOF` lines, as the planner writes them behind "done |". */
  done: readonly string[];
  /** Turned down at first; with this line added it is believed, but not kept for replay. */
  afterDoubt?: string;
};

const step = (kind: HistoryEntry["kind"], role: string, name: string, text?: string) => ({
  kind,
  role,
  name,
  ...(text === undefined ? {} : { text }),
  outcome: "state changed" as const,
});
export const click = (name: string): HistoryEntry => step("click", "button", name);
export const fill = (name: string, text: string): HistoryEntry =>
  step("fill", "textbox", name, text);
export const choose = (name: string, text: string): HistoryEntry =>
  step("select", "combobox", name, text);
export const idle = (entry: HistoryEntry): HistoryEntry => ({
  ...entry,
  outcome: "no visible change",
});

export const control = (
  role: string,
  name: string,
  status?: Candidate["status"],
): Shown["candidates"][number] => ({ role, name, ...(status ? { status } : {}) });

function shown(of: string | PageOf): Shown {
  const { controls = [], ...page } = typeof of === "string" ? { text: of } : of;
  return {
    page: { url: "http://site.test/", title: "", text: "", digest: "d", ...page },
    candidates: controls,
  };
}

export function seenIn(c: ClaimCase): Seen {
  const now = shown(c.now);
  const start = shown(c.start);
  return {
    now,
    messages: now.page.alerts ?? "",
    start,
    arrived: c.arrived === undefined ? start : shown(c.arrived),
    steps: c.steps,
  };
}

export function proofIn(c: ClaimCase): DoneProof[] {
  return [...c.done, ...(c.afterDoubt === undefined ? [] : [c.afterDoubt])].map((line) => {
    const cut = line.indexOf("|");
    return { part: line.slice(0, cut).trim(), shownBy: line.slice(cut + 1).trim() };
  });
}
