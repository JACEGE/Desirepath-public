import type { Candidate } from "@desirepath/core";

/** Mean character probability from which OCR text counts as readable (waives the fail-closed gate, identifies a control on replay). */
export const READABLE_CONFIDENCE = 0.6;
/** From which a text rung may choose a visual candidate by its text without asking the multimodal rung. */
export const CONFIDENT_CONFIDENCE = 0.85;

/** At least two letters or digits: a caption or label somebody can act on. */
export function hasLetters(text: string | undefined): boolean {
  return (text?.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 2;
}

/** Case, accents' composition, spacing and punctuation insensitive form of a caption ("Pay  now!" = "pay now"). */
export function normalizeText(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** The text of a visual candidate when OCR read it at least with `min` confidence and it is usable. */
export function textOf(
  candidate: Pick<Candidate, "visibleText">,
  min = READABLE_CONFIDENCE,
): string | undefined {
  const read = candidate.visibleText;
  return read && read.confidence >= min && hasLetters(read.text) ? read.text : undefined;
}

/** A caption read with enough confidence to act on it without a second opinion. */
export function confidentText(candidate: Pick<Candidate, "visibleText">): string | undefined {
  return textOf(candidate, CONFIDENT_CONFIDENCE);
}

/**
 * Two captions are the same control's text. `exact` (irreversible controls) compares the captions
 * as read, with whitespace collapsed; otherwise case and punctuation do not matter.
 */
export function sameText(a: string, b: string, exact = false): boolean {
  const collapse = (s: string) => s.replace(/\s+/g, " ").trim();
  return exact ? collapse(a) === collapse(b) : normalizeText(a) === normalizeText(b);
}
