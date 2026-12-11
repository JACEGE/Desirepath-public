import type { Candidate } from "@desirepath/core";

function tokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((t) => t.length > 1),
  );
}

/**
 * Keeps at most `limit` candidates (original order preserved), preferring those whose
 * role/name share the most words with the goal. Dropped candidates are simply unscored.
 */
export function prefilter(
  goal: string,
  candidates: readonly Candidate[],
  limit: number,
): Candidate[] {
  if (candidates.length <= limit) return [...candidates];
  const goalTokens = tokens(goal);
  const scored = candidates.map((c, index) => {
    let overlap = 0;
    for (const t of tokens(`${c.role} ${c.name}`)) if (goalTokens.has(t)) overlap += 1;
    return { c, index, overlap };
  });
  const keep = scored
    .sort((a, b) => b.overlap - a.overlap || a.index - b.index)
    .slice(0, limit)
    .sort((a, b) => a.index - b.index);
  return keep.map((s) => s.c);
}
