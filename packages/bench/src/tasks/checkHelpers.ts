/** Pure helpers shared by the checkers (unit-tested offline). */

/** "$1,234.50" -> 1234.5; NaN when there is no number. */
export function parseMoney(text: string): number {
  const digits = text.replace(/[^0-9.-]/g, "");
  return /\d/.test(digits) ? Number(digits) : NaN;
}

/** Non-decreasing and not constant (a constant list proves nothing about the sort). */
export function isSortedAscending(values: readonly number[]): boolean {
  if (values.length < 2 || values.some(Number.isNaN)) return false;
  const rises = values.some((v, i) => i > 0 && v > (values[i - 1] ?? v));
  return rises && values.every((v, i) => i === 0 || v >= (values[i - 1] ?? v));
}

/** All values of every query key, e.g. `?a=1&a=2` -> { a: ["1", "2"] }. */
export function queryParams(url: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [key, value] of new URL(url).searchParams) (out[key] ??= []).push(value);
  return out;
}

export const sameText = (a: string, b: string): boolean =>
  a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();
