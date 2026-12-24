import { createHash } from "node:crypto";
import { FINGERPRINT_VERSION, type Candidate, type StateFingerprint } from "@desirepath/core";
import { normalizeName } from "./normalizeName.js";

const HASH_HEX_LENGTH = 24;

/** scheme + host + port, no path. Falls back to the raw input if it is not a URL. */
export function originOf(urlOrOrigin: string): string {
  try {
    const { origin, protocol } = new URL(urlOrOrigin);
    return origin === "null" ? protocol : origin;
  } catch {
    return urlOrOrigin;
  }
}

function candidateSignature(c: Pick<Candidate, "role" | "actions" | "name" | "nameFrom">): string {
  const actions = [...new Set(c.actions)].sort().join(",");
  return `${c.role.toLowerCase()}|${actions}|${c.nameFrom ? "" : normalizeName(c.name)}`;
}

/**
 * Pure fingerprint of a page state: sha256 over the sorted multiset of
 * `role|sortedActions|normalizedName` of its candidates. Order-insensitive;
 * ignores derived names, numbers, boxes, locators, ids, scroll position (offscreen) and selected-tab state (a tab view is
 * told apart by the buttons it shows, not by aria-selected).
 */
export function fingerprintState(
  urlOrOrigin: string,
  candidates: readonly Candidate[],
): StateFingerprint {
  const signatures = candidates.map(candidateSignature).sort();
  const hash = createHash("sha256")
    .update(signatures.join("\n"))
    .digest("hex")
    .slice(0, HASH_HEX_LENGTH);
  return { version: FINGERPRINT_VERSION, origin: originOf(urlOrOrigin), hash };
}
