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
