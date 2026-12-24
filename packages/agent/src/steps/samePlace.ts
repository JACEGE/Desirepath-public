import type { Observation } from "../StateObserver.js";

const wordsOn = ({ page }: Observation): Set<string> =>
  new Set((page?.text ?? "").toLowerCase().match(/[\p{L}\p{M}]+/gu));

export function isSamePlace(before: Observation, now: Observation): boolean {
  if (before.url !== now.url) return false;
  const words = wordsOn(before);
  if (words.size === 0) return before.state.hash === now.state.hash;
  const shown = wordsOn(now);
  return [...words].every((word) => shown.has(word));
}
