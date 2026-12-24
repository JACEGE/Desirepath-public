import type { Candidate, HistoryEntry } from "@desirepath/core";
import type { Observation } from "./StateObserver.js";

const WORDS = [
  ["checked", "checked", "unchecked"],
  ["selected", "selected", "deselected"],
  ["expanded", "expanded", "collapsed"],
] as const;

/**
 * The state a click left its control in. On another page only when it is another state than before:
 * a menu link that is closed there says nothing about the click.
 */
export function stateAfter(
  from: Observation,
  to: Observation,
  clicked: Candidate,
): Pick<HistoryEntry, "now"> {
  const now = to.candidates.find((c) => c.locator === clicked.locator && c.role === clicked.role);
  if (!now) return {};
  for (const [flag, yes, no] of WORDS) {
    const after = now.status?.[flag];
    if (after === undefined) continue;
    const told = after !== clicked.status?.[flag] || (flag === "checked" && from.url === to.url);
    if (told) return { now: after ? yes : no };
  }
  return {};
}
