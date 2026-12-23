import type { PageEvidence } from "@desirepath/core";
import { type Shown, whereShown } from "./shown.js";
import { clausesOf } from "./taskParts.js";

const ERROR =
  /\b(?:error|invalid|incorrect|wrong|failed|failure|denied|required|try again)\b|\b(?:could|can|was|were|is|does|did)(?: not|n['’]t)\b|\bcannot\b|\bnot (?:found|available|allowed|saved|sent)\b/i;
const NO_ERROR = /\b(?:no|0|without)\s+(?:\w+\s+)?(?:errors?|failures?)\b/gi;
/** Outside of a message only what hardly means anything else. */
const PLAIN_ERROR =
  /\b(?:is|are) (?:required|invalid)\b|\binvalid \w+|\bwent wrong\b|\btry again\b|\b(?:could not|couldn['’]t|unable to|failed to) \w+/gi;
const TO_OPEN = /\b(?:dialog\w*|pop-?up|modal|open|show|view)\b/i;

const complains = (text: string): boolean => ERROR.test(text.replace(NO_ERROR, ""));

/**
 * What the page itself says against a success. Only what was not there when the run began counts, and
 * only what the task does not ask for.
 */
export function pageTrouble(
  task: string,
  page: PageEvidence,
  start: PageEvidence | undefined,
  quotes: readonly string[] = [],
): string[] {
  const alerts = page.alerts ?? "";
  const found: string[] = [];
  if (asksSomething(task, page, start, quotes)) {
    found.push("a dialog is still open and waits for an answer");
  }
  if (alerts !== start?.alerts && complains(alerts) && !complains(task)) {
    found.push("a message on the page reports a problem");
  }
  if (isError(page) && !(start && isError(start))) {
    found.push(`the page answered with the error status ${page.status}`);
  }
  return found;
}

const isError = ({ status = 200 }: PageEvidence): boolean => status >= 400;

/** Words outside of any message that sound like an error and were not on the page before. */
export function soundsWrong(task: string, page: PageEvidence, earlier: readonly Shown[]): string[] {
  if (complains(task)) return [];
  const now = page.text.match(PLAIN_ERROR) ?? [];
  const fresh = now.filter((words) => !earlier.some((e) => e.page.text.includes(words)));
  return fresh.length > 0 ? ["the page now says something that sounds like an error"] : [];
}

/** An open question, unless opening just this dialog was the last thing to do. */
function asksSomething(
  task: string,
  { dialog }: PageEvidence,
  start: PageEvidence | undefined,
  quotes: readonly string[],
): boolean {
  if (!dialog || dialog.buttons < 2 || !dialog.text.includes("?")) return false;
  if (dialog.text === start?.dialog?.text) return false;
  const inside: Shown = {
    page: { url: "", title: "", text: dialog.text, digest: "" },
    candidates: [],
  };
  const wanted = TO_OPEN.test(clausesOf(task).at(-1) ?? "");
  return !(wanted && quotes.some((quote) => whereShown(inside, quote)));
}
