export const DURATION_WINDOW = 20;

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const hi = sorted[mid] ?? 0;
  const lo = sorted[mid - 1] ?? hi;
  return sorted.length % 2 === 1 ? hi : (lo + hi) / 2;
}

/** Appends and keeps only the last `DURATION_WINDOW` entries. */
export function pushDuration(window: readonly number[], value: number): number[] {
  return [...window, value].slice(-DURATION_WINDOW);
}
