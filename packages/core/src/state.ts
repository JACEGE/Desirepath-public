import { z } from "zod";

export const StateFingerprintSchema = z.object({
  version: z.literal(1),
  origin: z.string().min(1),
  hash: z.string().min(1),
});
export type StateFingerprint = z.infer<typeof StateFingerprintSchema>;

export function sameState(a: StateFingerprint, b: StateFingerprint): boolean {
  return a.version === b.version && a.origin === b.origin && a.hash === b.hash;
}
