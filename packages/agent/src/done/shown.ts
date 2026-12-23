import type { Candidate, PageEvidence } from "@desirepath/core";
import { statusLabels } from "@desirepath/decision";
import { normalizeName } from "@desirepath/memory";
import { indexOfPhrase, wordsOf } from "./words.js";

/** What a page shows to the planner, with every variable's value masked. */
export type Shown = {
  page: PageEvidence;
  candidates: readonly Pick<Candidate, "role" | "name" | "context" | "status">[];
};

/** Words further apart than this do not belong to the same row or card. */
const NEAR = 8;
const LABEL = /^(?:url|title|text|page text|page|open dialog|elements?)\s*:\s*/i;
const SEPARATOR = /\s*(?:\||;|,\s|…|\.\.\.|\n|->|→)\s*/;

/** The quote without the labels and numbers the prompt puts in front of what it shows. */
export function cleanQuote(quote: string): string {
  return quote
    .trim()
    .replace(/^["'“”]+|["'“”]+$/g, "")
    .replace(LABEL, "")
    .replace(/^#\d+\s+/, "")
    .replace(/^["'“”]+|["'“”]+$/g, "");
}

/** What was copied in one go: a quote of several cells or lines comes with separators. */
export function piecesOf(quote: string): string[] {
  return cleanQuote(quote)
    .split(SEPARATOR)
    .filter((piece) => wordsOf(piece).length > 0);
}

/** All pieces, in order: each stands there word for word, and not far from the one before. */
function hasRow(source: readonly string[], pieces: readonly string[][], near: number): boolean {
  const [first, ...rest] = pieces;
  if (!first) return false;
  for (let at = indexOfPhrase(source, first); at >= 0; at = indexOfPhrase(source, first, at + 1)) {
    let end = at + first.length;
    const complete = rest.every((piece) => {
      const next = indexOfPhrase(source, piece, end);
      if (next < 0 || next - end > near) return false;
      end = next + piece.length;
      return true;
    });
    if (complete) return true;
  }
  return false;
}

/** An element as the planner's list words it, and whether that says anything about its state. */
function elementText(c: Shown["candidates"][number]): string {
  return [c.name, c.role, c.context ?? "", ...statusLabels(c.status)].join(" ");
}

export type Where = "text" | "element" | undefined;

/** Where the page shows the quote. `mask` = numbers may differ, as they do between two good runs. */
export function whereShown(shown: Shown, quote: string, mask = false): Where {
  const words = (text: string) => wordsOf(mask ? normalizeName(text) : text);
  const pieces = piecesOf(quote).map(words);
  const { url, title, text, dialog } = shown.page;
  const texts = [text, title, url, dialog?.text ?? ""];
  if (texts.some((source) => hasRow(words(source), pieces, NEAR))) return "text";
  const inElement = shown.candidates.some((c) => hasRow(words(elementText(c)), pieces, Infinity));
  return inElement ? "element" : undefined;
}
