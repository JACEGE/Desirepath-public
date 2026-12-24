import type { Action, Candidate } from "@desirepath/core";

/** Phrases (en/de) of actions that cannot be undone: buy, pay, send, delete, order. */
const PHRASES = [
  "buy",
  "buy now",
  "purchase",
  "pay",
  "pay now",
  "place order",
  "order now",
  "confirm order",
  "submit payment",
  "confirm payment",
  "delete",
  "delete account",
  "remove account",
  "send",
  "send message",
  "kaufen",
  "jetzt kaufen",
  "bezahlen",
  "jetzt bezahlen",
  "bestellen",
  "jetzt bestellen",
  "zahlungspflichtig bestellen",
  "löschen",
  "konto löschen",
  "senden",
  "absenden",
  "abschicken",
];

/**
 * Phrases of steps that commit to what was chosen, but can usually be cancelled: no question to the user,
 * and yet not to be done while the choice contradicts the task.
 */
const COMMITMENTS = ["book", "reserve", "buchen", "reservieren"];

const LETTER = String.raw`[\p{L}\p{N}]`;
const patternOf = (phrases: readonly string[]): RegExp =>
  new RegExp(
    `(?<!${LETTER})(${phrases.map((p) => p.replace(/ /g, String.raw`\s+`)).join("|")})(?!${LETTER})`,
    "iu",
  );
const PATTERN = patternOf(PHRASES);
const COMMITS = patternOf(COMMITMENTS);

export const commits = (text: string): boolean => COMMITS.test(text);

/** Returns the matched phrase when the candidate looks irreversible, else undefined. */
export function irreversibleReason(
  candidate: Pick<Candidate, "name"> & Partial<Pick<Candidate, "role">>,
): string | undefined {
  return PATTERN.exec(candidate.name)?.[1];
}

/** Matched phrase when the model's label of a stored visual target reads like an irreversible action. */
export function irreversibleLabel(target: { label?: string }): string | undefined {
  return target.label === undefined ? undefined : PATTERN.exec(target.label)?.[1];
}

/** Matched phrase when text read from the screen (OCR) reads like an irreversible action. */
export function irreversibleText(text: string | undefined): string | undefined {
  return text === undefined ? undefined : PATTERN.exec(text)?.[1];
}

/** Asked before an irreversible action runs; resolves true to allow it. */
export type ConfirmFn = (action: Action) => Promise<boolean>;

/** Default policy: deny unless a confirm callback says yes. */
export async function isConfirmed(
  action: Action,
  confirm: ConfirmFn | undefined,
): Promise<boolean> {
  if (!confirm) return false;
  return confirm(action);
}
