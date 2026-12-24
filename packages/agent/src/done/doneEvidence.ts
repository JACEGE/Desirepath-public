import type { DoneProof, HistoryEntry, PageEvidence } from "@desirepath/core";
import { normalizeName } from "@desirepath/memory";
import { citedSteps } from "./doneSteps.js";
import { asksForOrder, listedValues, listsInRow } from "./order.js";
import { pageTrouble, soundsWrong } from "./pageTrouble.js";
import { type Seen, evidenceText, orderWeakness, weakness } from "./partEvidence.js";
import { type Shown, cleanQuote, whereShown } from "./shown.js";
import { clausesOf, saysNothingToDo, unaccounted } from "./taskParts.js";
import { contentWords, countShared, wordsOf } from "./words.js";

/** `missing` = not proved; `odd` = everything is proved, but something speaks against it. */
export type Doubts = { missing: string[]; odd: string[] };

/** Weighs a claim: every part of the task needs its own evidence, and the page must not contradict. */
export function weighProof(
  task: string,
  proof: readonly DoneProof[],
  seen: Seen & { asked: boolean },
): Doubts {
  if (proof.length === 0) return { missing: ["you named no part and no proof"], odd: [] };
  const idle = proof.filter((p) => seen.asked && saysNothingToDo(p.shownBy));
  const claimed = proof.filter((p) => !idle.includes(p));
  const orders = clausesOf(task).filter(asksForOrder);
  const isOrder = (p: DoneProof) =>
    asksForOrder(p.part) || orders.some((o) => countShared(contentWords(o), p.part) > 0);
  const plain = claimed.filter((p) => !(isOrder(p) && listedValues(p.shownBy).length > 1));
  const against = contradictions(task, seen, claimed);
  const evidence = [...claimed, ...idle].map((p) => ({
    ...p,
    evidence: idle.includes(p) ? p.part : evidenceText(p, seen.steps),
  }));
  return {
    missing: [
      ...plain.map((p) => weakness(p, seen)),
      ...orders.map((wish) => orderWeakness(wish, claimed, seen)),
      ...sharedEvidence(claimed, seen.steps),
      ...unaccounted(task, evidence, seen.steps).map(
        (w) => `no part of its own for ${JSON.stringify(w)}`,
      ),
      ...against.missing,
    ].filter((doubt) => doubt !== undefined),
    odd: [
      ...idle.map((p) => `${JSON.stringify(p.part)} was taken to ask for nothing`),
      ...missedTargets(seen.steps, task),
      ...against.odd,
    ],
  };
}

/** What the page itself says against a success. */
export function contradictions(task: string, seen: Seen, proof: readonly DoneProof[]): Doubts {
  const { start, arrived, now } = seen;
  const earlier = [start, arrived].filter((s) => s !== undefined);
  const quotes = proof.map((p) => p.shownBy);
  return {
    missing: pageTrouble(task, now.page, start?.page, quotes),
    odd: soundsWrong(task, now.page, earlier),
  };
}

/** The same evidence for two parts, although it speaks about only one of them. */
function sharedEvidence(proof: readonly DoneProof[], steps: readonly HistoryEntry[]): string[] {
  const keyOf = (p: DoneProof) => citedSteps(p.shownBy).join() || wordsOf(p.shownBy).join(" ");
  return proof
    .filter((p, i) => {
      const again = proof.slice(0, i).some((earlier) => keyOf(earlier) === keyOf(p));
      return again && countShared(contentWords(p.part), evidenceText(p, steps)) === 0;
    })
    .map((p) => `${JSON.stringify(p.part)} has no evidence of its own`);
}

/** The quotes a replay can look for again: those on the page itself, not in a passing message. */
export function lastingEvidence(proof: readonly DoneProof[], now: Shown): string[] {
  const { alerts = "" } = now.page;
  const passing: Shown = { page: { ...EMPTY, text: alerts }, candidates: [] };
  const quotes = proof
    .filter((p) => citedSteps(p.shownBy).length === 0)
    .map((p) => cleanQuote(p.shownBy))
    .filter((quote) => showsEvidence(now, [quote]) && !whereShown(passing, quote));
  return [...new Set(quotes)];
}

/**
 * Whether the page shows everything that proved the goal when the route was learned. Numbers may
 * differ (a price, an order number), but not those of a sorted list.
 */
export function showsEvidence(now: Shown, evidence: readonly string[]): boolean {
  return evidence.every((quote) => {
    const values = listedValues(quote);
    if (values.length > 1) {
      return listsInRow(now.page.text, values) !== false || whereShown(now, quote) !== undefined;
    }
    return whereShown(now, quote, true) !== undefined;
  });
}

const EMPTY: PageEvidence = { url: "", title: "", text: "", digest: "" };

/**
 * Things the task names that a step looked for and that no later step got to work. What counts is what
 * the task calls it: a control may be renamed by the run itself ("Cart, empty" -> "Cart, 1 item").
 */
export function missedTargets(history: readonly HistoryEntry[], task: string): string[] {
  const asked = new Set(wordsOf(task));
  const named = (e: HistoryEntry) =>
    contentWords(normalizeName(e.name)).filter((w) => asked.has(w));
  return history
    .filter((e, i) => {
      const words = named(e);
      if (e.outcome !== "failed" || words.length === 0) return false;
      const later = history.slice(i + 1).filter((l) => l.outcome !== "failed");
      return !later.some((l) => words.every((w) => named(l).includes(w)));
    })
    .map((e) => `"${e.name}" was looked for but never found or never worked`);
}
