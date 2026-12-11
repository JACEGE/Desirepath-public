import type { StateFingerprint } from "@desirepath/core";

/** Map key for a state (origin is part of identity; hashes alone may collide across sites). */
export function stateKey(s: StateFingerprint): string {
  return `${s.version}|${s.origin}|${s.hash}`;
}
