import type { DoneProof, HistoryEntry } from "@desirepath/core";
import { citedSteps, holds, isAbout, stepText, worked } from "./doneSteps.js";
import { asksForOrder, directionOf, listedValues, listsInRow, runsInOrder } from "./order.js";
import { type Shown, cleanQuote, whereShown } from "./shown.js";
import { contentWords, countShared, wordsOf } from "./words.js";

/** What a claim is weighed against. Every variable's value is masked in all of it. */
export type Seen = {
  now: Shown;
  /** Messages the planner still saw; a toast may be gone by now. */
  messages: string;
  start: Shown | undefined;
  /** The page that is open, as it was when the run first came there. */
  arrived: Shown | undefined;
  /** As the planner's list numbers them. */
  steps: readonly HistoryEntry[];
};

/** Getting somewhere is shown by the page as it opened; a change is not. */
const TO_GET_THERE =
  /\b(?:open|go to|visit|navigat|find|found|show|view|search|log(?:ged)? ?in|sign(?:ed)? ?in)\w*/i;
const STATE = /\b(?:checked|unchecked|has selection|filled|expanded|collapsed)\b/i;
const MAX_ECHO = 80;

const echo = (text: string): string => JSON.stringify(text.slice(0, MAX_ECHO));

/** What the evidence of a proof says: the cited steps, or the quote itself. */
export function evidenceText(proof: DoneProof, steps: readonly HistoryEntry[]): string {
  const cited = citedSteps(proof.shownBy);
  if (cited.length === 0) return cleanQuote(proof.shownBy);
  return cited
    .map((n) => steps[n - 1])
    .filter(worked)
    .map(stepText)
    .join(" ");
}

/** Why the proof does not show its part; undefined = it does, as far as code can tell. */
export function weakness(proof: DoneProof, seen: Seen): string | undefined {
  const { part, shownBy } = proof;
  if (wordsOf(shownBy).length === 0) return `you named nothing that shows ${echo(part)}`;
  const cited = citedSteps(shownBy);
  if (cited.length > 0) {
    const bad = cited.find((n) => !worked(seen.steps[n - 1]));
    if (bad === undefined) return undefined;
    return `${seen.steps[bad - 1] ? `step ${bad} changed nothing` : `there is no step ${bad}`} (${echo(part)})`;
  }
  return quoteWeakness(part, cleanQuote(shownBy), seen);
}

function quoteWeakness(part: string, quote: string, seen: Seen): string | undefined {
  const { now, steps } = seen;
  const message: Shown = { page: { ...now.page, text: seen.messages }, candidates: [] };
  const where = whereShown(now, quote) ?? whereShown(message, quote);
  if (steps.some((step) => worked(step) && holds(step, quote))) return undefined;
  if (!where) return `nothing on the page reads ${echo(quote)} (${echo(part)})`;
  const why = `${echo(quote)} does not show ${echo(part)}`;
  if (isControlFor(part, quote, now)) return `${why}: it is a control nobody has used`;
  if (steps.some((step) => worked(step) && isAbout(step, { part, quote }))) return undefined;
  if (where === "element" && STATE.test(quote)) return undefined;
  const old = sinceWhen(part, quote, seen);
  return old && `${why}: it was there ${old}`;
}

/** Since when the page has shown the quote, if that is too long to be the work of this run. */
function sinceWhen(part: string, quote: string, { now, start, arrived }: Seen): string | undefined {
  if (start && whereShown(start, quote)) return "before you did anything";
  if (TO_GET_THERE.test(part) || !arrived || !whereShown(arrived, quote)) return undefined;
  // Nothing was changed here: reaching the page is what the run did, and all it says came with that.
  if (arrived.page.text === now.page.text) return undefined;
  return "when the page opened; which step did it?";
}

/** The quote is the name of what would do the part: a Save button does not show anything was saved. */
function isControlFor(part: string, quote: string, now: Shown): boolean {
  const words = wordsOf(quote);
  const named = now.candidates.some((c) => wordsOf(c.name).join(" ") === words.join(" "));
  return named && countShared(contentWords(quote), part) === contentWords(quote).length;
}

/** Why the proofs do not show that the page is in the order this wish of the task asks for. */
export function orderWeakness(
  wish: string,
  proofs: readonly DoneProof[],
  seen: Seen,
): string | undefined {
  const words = contentWords(wish);
  const own = proofs.filter((p) => asksForOrder(p.part) || countShared(words, p.part) > 0);
  const reasons = own.map((proof) => orderProofWeakness(wish, proof, seen));
  if (reasons.includes(undefined)) return undefined;
  const ask = `for ${echo(wish)} name the first three values of what is sorted, as the page lists them`;
  return reasons.find((reason) => reason !== "") || ask;
}

function orderProofWeakness(wish: string, proof: DoneProof, seen: Seen): string | undefined {
  const cited = citedSteps(proof.shownBy);
  if (cited.length > 0) {
    // Once something was opened from the list, the list is no longer there to look at.
    const later = seen.steps.slice(Math.max(...cited));
    const gone = later.some((s) => worked(s) && s.kind === "click");
    return gone && cited.every((n) => worked(seen.steps[n - 1])) ? undefined : "";
  }
  const values = listedValues(cleanQuote(proof.shownBy));
  if (values.length < 2) return "";
  const listed = listsInRow(seen.now.page.text, values);
  if (listed === "more") return "";
  const shown = values.map((v) => v.slice(0, 30)).join(", ");
  if (!listed) return `the page does not list ${echo(shown)} one after the other`;
  return runsInOrder(values, directionOf(`${wish} ${proof.part}`))
    ? undefined
    : `${echo(shown)} is not the order ${echo(wish)} asks for`;
}
