import type { Candidate, StateFingerprint } from "@desirepath/core";
import { stateKey } from "@desirepath/memory";
import type { Observation } from "./StateObserver.js";

/**
 * "Do not pick this element in this state" (state + locator), independent of field contents.
 * Enter in a field is a different step than filling it, so it has its own key.
 */
export function avoidKey(state: StateFingerprint, locator: string, press = false): string {
  return `${stateKey(state)}|${locator}${press ? "|press" : ""}`;
}

/** The status without `offscreen`: scrolling must not look like progress or re-open blocked candidates. */
function fieldState(c: Candidate): Omit<NonNullable<Candidate["status"]>, "offscreen"> {
  const { offscreen: _offscreen, ...rest } = c.status ?? {};
  return rest;
}

/**
 * Stable summary of everything that can change without the fingerprint changing (field states).
 * Also the "form contents" part of a block key: a click that did nothing is only known to do
 * nothing GIVEN these states (an empty-form submit says nothing about the filled form).
 */
export function statusSignature(observation: Observation): string {
  return observation.candidates
    .map(
      (c) =>
        `${c.role}|${c.name}|${JSON.stringify(fieldState(c))}|${c.options?.chosen?.text ?? ""}`,
    )
    .sort()
    .join("\n");
}

/**
 * "This did nothing" holds for one state AND one set of field states: filling/checking anything
 * changes the signature and so re-opens every candidate that was blocked before (e.g. Sign in
 * clicked on an empty form). On vision pages the whole-screenshot signature is part of the key too, so
 * a click whose only effect lies outside every detected box (a drawn shape) also re-opens the blocks.
 * The page's text is part of it too: a sort header that reordered the rows may be clicked again.
 */
export function blockKey(observation: Observation, candidate: Candidate): string {
  return `${observation.state.hash}|${candidate.locator}|${candidate.actions.join(",")}|${statusSignature(observation)}|${observation.frame ?? ""}|${observation.page?.digest ?? ""}`;
}
