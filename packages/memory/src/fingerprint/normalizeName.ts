/**
 * Normalizes an accessible name so volatile parts do not change a fingerprint:
 * every run of digits becomes a single "#" (so 9 -> 10 is stable), whitespace is collapsed, then trimmed and lower-cased.
 */
export function normalizeName(name: string): string {
  return name.replace(/\d+/g, "#").replace(/\s+/g, " ").trim().toLowerCase();
}
