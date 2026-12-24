import type { HistoryEntry } from "@desirepath/core";
import { contentWords, countShared, wordsOf } from "./words.js";

const CITED = /^(?:done\s+)?steps?\s*#?(\d+(?:\s*(?:,|and|&|\+|-|to)?\s*(?:steps?\s*)?#?\d+)*)/i;

/** The numbers of the done steps a proof names ("step 2", "steps 2-4"); empty = it quotes words. */
export function citedSteps(proof: string): number[] {
  const list = CITED.exec(proof.trim())?.[1];
  if (list === undefined) return [];
  const range = /^(\d+)\s*(?:-|to)\s*(\d+)$/.exec(list);
  if (!range) return [...list.matchAll(/\d+/g)].map((m) => Number(m[0]));
  const [from, to] = [Number(range[1]), Number(range[2])];
  return Array.from({ length: Math.max(0, Math.min(to - from + 1, 50)) }, (_, i) => from + i);
}

/** It verifiably did something. Typing over a filled field does, although nothing visible tells. */
export function worked(step: HistoryEntry | undefined): step is HistoryEntry {
  if (!step || step.outcome === "failed") return false;
  return step.outcome === "state changed" || step.kind === "fill" || step.kind === "select";
}

/** What a step was about: its element and what was typed or chosen. */
export function stepText(step: HistoryEntry): string {
  const typed = step.placeholder ?? step.text ?? "";
  return [step.label, step.name, typed].filter(Boolean).join(" ");
}

/**
 * Whether a step that worked is about this part: it holds the quoted words, its name is among them, or
 * it holds half of the part's words.
 */
export function isAbout(step: HistoryEntry, about: { part: string; quote?: string }): boolean {
  const { part, quote = "" } = about;
  if (holds(step, quote)) return true;
  const name = contentWords(step.name);
  if (name.length > 0 && countShared(name, quote) === name.length) return true;
  const words = contentWords(part);
  return words.length > 0 && countShared(words, stepText(step)) * 2 >= words.length;
}

/** How the planner's list of done steps words them. */
const LISTED =
  /\b(?:clicked|filled|selected in|pressed enter in|with|state changed)\b|->\s*now\b|["%]/gi;

/** Whether all the quoted words are the step's own, copied from the list of done steps or not. */
export function holds(step: HistoryEntry, quote: string): boolean {
  const quoted = wordsOf(quote.replace(LISTED, " ")).filter(
    (word) => word !== step.role && word !== step.now,
  );
  return quoted.length > 0 && countShared(quoted, stepText(step)) === quoted.length;
}
