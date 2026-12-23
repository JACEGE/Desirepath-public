import type { DoneProof, HistoryEntry } from "@desirepath/core";
import { isAbout, worked } from "./doneSteps.js";
import { asksForOrder } from "./order.js";
import { contentWords, countShared, wordsOf } from "./words.js";

const CUTS = /[.!?;]\s+|,\s*|\n+|\s+(?:and|then)\s+/i;
const QUOTED = /"[^"]*"|“[^”]*”|'[^']{2,}'(?!\w)/gu;
/** Says where, not what: "On the settings page, ..." */
const PLACE = /^(?:on|in|at|from|using|via)\s/i;
/** Only the way to what follows, which shows by itself that this was done. */
const ON_THE_WAY = /^(?:please\s+)?(?:open|go|visit|navigate|find|view|search)\b/i;
/** What must not happen leaves nothing to show. */
const NEGATED = /\b(?:not|never|without|don['’]t|no)\b/i;

/** The task cut where another wish may begin; quoted text stays whole. */
export function clausesOf(task: string): string[] {
  const quotes: string[] = [];
  const kept = task.replace(QUOTED, (quote) => `\uE000${quotes.push(quote) - 1}\uE000`);
  const clauses = kept
    .split(CUTS)
    .map((clause) =>
      clause.replace(/\uE000(\d+)\uE000/g, (_, index) => quotes[Number(index)] ?? "").trim(),
    )
    .filter((clause) => contentWords(clause).length > 0 && !NEGATED.test(clause))
    .reduce<string[]>(joinOrder, []);
  const wishes = clauses.filter((clause) => !PLACE.test(clause));
  return wishes.length > 0 ? wishes : clauses;
}

/** "Sort by price, cheapest first" is one wish. */
function joinOrder(clauses: string[], clause: string): string[] {
  const before = clauses.at(-1);
  if (before === undefined || !asksForOrder(before) || !asksForOrder(clause)) {
    return [...clauses, clause];
  }
  return [...clauses.slice(0, -1), `${before}, ${clause}`];
}

/**
 * Wishes of the task the proofs do not account for: no evidence and no step that worked speaks about
 * them, and no line of the claim is theirs. A line that already speaks for one wish is not counted for
 * a second one.
 */
export function unaccounted(
  task: string,
  proofs: readonly (DoneProof & { evidence: string })[],
  steps: readonly HistoryEntry[],
): string[] {
  const taken = new Set<number>();
  const covers = (text: string, words: readonly string[]) => countShared(words, text) > 0;
  return clausesOf(task).filter((clause, i, all) => {
    if (i < all.length - 1 && ON_THE_WAY.test(clause)) return false;
    const words = contentWords(clause);
    const shown = proofs.findIndex((p) => covers(p.evidence, words));
    if (shown >= 0) taken.add(shown);
    if (shown >= 0 || steps.some((s) => worked(s) && isAbout(s, { part: clause }))) return false;
    const owner = proofs.findIndex((p, at) => !taken.has(at) && covers(p.part, words));
    if (owner >= 0) taken.add(owner);
    return owner < 0;
  });
}

export const saysNothingToDo = (proof: string): boolean =>
  /^nothing(?: to do)?$/.test(wordsOf(proof).join(" "));
