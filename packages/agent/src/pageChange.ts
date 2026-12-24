import { setTimeout as sleep } from "node:timers/promises";
import { statusSignature } from "./candidateKeys.js";
import type { Observation, StateObserver } from "./StateObserver.js";

const LOOKS = 3;
const LOOK_PAUSE_MS = 250;

/** An empty or missing digest means "unknown", never "unchanged" or "changed". */
export function textChanged(from: Observation, to: Observation): boolean {
  const before = from.page?.digest;
  const after = to.page?.digest;
  return Boolean(before && after) && before !== after;
}

/** Another address, other controls or other text: the run is somewhere new. */
export function pageChanged(from: Observation, to: Observation): boolean {
  return from.url !== to.url || from.state.hash !== to.state.hash || textChanged(from, to);
}

/** The page changed, or what its fields and boxes hold. */
export function visiblyChanged(from: Observation, to: Observation): boolean {
  return pageChanged(from, to) || statusSignature(from) !== statusSignature(to);
}

/**
 * Vision pages: a click can change pixels outside every detected box (selection ring, a drawn
 * shape), which region signatures cannot see. Compared only when both sides have a frame.
 */
export function pixelsChanged(from: Observation, to: Observation): boolean {
  return from.frame !== undefined && to.frame !== undefined && from.frame !== to.frame;
}

/**
 * Whether a step that left the page in the same state did something all the same: other text, another
 * state of a control, other pixels. Only one side may have visual candidates, so those do not count.
 */
export function leftMark(from: Observation, to: Observation): boolean {
  return textChanged(from, to) || pixelsChanged(from, to) || domStatus(from) !== domStatus(to);
}

function domStatus(observation: Observation): string {
  const candidates = observation.candidates.filter((c) => c.source === "dom");
  return statusSignature({ ...observation, candidates });
}

/** Looks again for a moment: the first observation that differs, or undefined when none does. */
export async function waitForChange(
  observer: Pick<StateObserver, "observe">,
  from: Observation,
  signal: AbortSignal,
): Promise<Observation | undefined> {
  for (let look = 0; look < LOOKS; look++) {
    await sleep(LOOK_PAUSE_MS, undefined, { signal });
    const now = await observer.observe(signal);
    if (pageChanged(from, now)) return now;
  }
  return undefined;
}
