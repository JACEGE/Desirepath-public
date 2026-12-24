import type { Candidate } from "@desirepath/core";
import type { Observation } from "../StateObserver.js";
import { isSamePlace } from "./samePlace.js";

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [];

const alike = (a: Candidate, b: Candidate): boolean => a.role === b.role && a.name === b.name;

function opensDialog(before: Observation, now: Observation): boolean {
  const dialog = now.page?.dialog;
  return dialog !== undefined && dialog.text !== before.page?.dialog?.text;
}

/** The controls of `now` that were not on the page before; of equal ones as many as there are more. */
function newOn(now: Observation, before: Observation): Candidate[] {
  const known = [...before.candidates];
  return now.candidates.filter((c) => {
    const at = known.findIndex((b) => alike(b, c) && b.context === c.context);
    if (at >= 0) known.splice(at, 1);
    return at < 0;
  });
}

/** None of the controls that were there is gone. */
function keepsAll(now: Observation, before: Observation): boolean {
  const count = (on: Observation, c: Candidate) => on.candidates.filter((o) => alike(o, c)).length;
  return before.candidates.every((c) => count(now, c) >= count(before, c));
}

/**
 * Whether the page has only got one more entry of what the run typed into it. Nothing that was there is
 * gone, every control that came carries a typed text, and no word is new but those of it.
 */
export function onlyEchoes(
  before: Observation,
  now: Observation,
  typed: readonly string[],
): boolean {
  if (!isSamePlace(before, now) || opensDialog(before, now) || !keepsAll(now, before)) return false;
  const carriesTyped = ({ name, context = "" }: Candidate): boolean =>
    typed.some((text) => `${name} ${context}`.toLowerCase().includes(text.toLowerCase()));
  const came = newOn(now, before);
  if (came.length === 0 || !came.every(carriesTyped)) return false;
  const namesOn = ({ candidates }: Observation) => candidates.map((c) => c.name).join(" ");
  const known = [before.page?.text ?? "", namesOn(before), ...typed].flatMap(wordsOf);
  return wordsOf(`${now.page?.text ?? ""} ${namesOn(now)}`).every((word) => known.includes(word));
}
