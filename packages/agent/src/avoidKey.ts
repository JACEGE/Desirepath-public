import type { StateFingerprint } from "@desirepath/core";
import { stateKey } from "@desirepath/memory";

/** "Do not pick this element in this state" (state + locator), independent of field contents. */
export function avoidKey(state: StateFingerprint, locator: string): string {
  return `${stateKey(state)}|${locator}`;
}
