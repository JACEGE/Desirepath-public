import { z } from "zod";

/**
 * Version of the fingerprint scheme that new fingerprints carry. 1 = candidates inside the viewport
 * (depended on the scroll position), 2 = every exposed candidate of the page. Version 1 is still
 * readable so an old database loads, but nothing of it matches a new state: the graph store
 * drops its version-1 edges when it opens (migration 3).
 */
export const FINGERPRINT_VERSION = 2;

export const StateFingerprintSchema = z.object({
  version: z.union([z.literal(1), z.literal(2)]),
  origin: z.string().min(1),
  hash: z.string().min(1),
});
export type StateFingerprint = z.infer<typeof StateFingerprintSchema>;

export function sameState(a: StateFingerprint, b: StateFingerprint): boolean {
  return a.version === b.version && a.origin === b.origin && a.hash === b.hash;
}
