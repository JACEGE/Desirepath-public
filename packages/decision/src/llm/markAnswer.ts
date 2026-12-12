import type { Candidate, MarkedScreenshot } from "@desirepath/core";

/** What a model may put in the `mark` field: the number (asked for), or a string it copied. */
export type MarkAnswer = number | string;

function byNumber(text: string, marks: MarkedScreenshot["marks"]): string | undefined {
  const digits = /^(?:mark\s*)?#?(\d+)$/i.exec(text)?.[1];
  return digits === undefined ? undefined : marks[Number(digits)];
}

/**
 * Maps a set-of-marks answer to a candidate. The prompt asks for the mark NUMBER; models still
 * sometimes answer with the candidate id ("v3") or with the opaque region name ("bblpchdf",
 * "region bblpchdf") they were shown earlier, so those resolve too. Anything else is unknown.
 */
export function candidateForMark(
  answer: MarkAnswer,
  shown: readonly Candidate[],
  marks: MarkedScreenshot["marks"],
): Candidate | undefined {
  const text = String(answer).trim();
  const id = byNumber(text, marks) ?? text;
  const byId = shown.find((c) => c.id === id);
  if (byId) return byId;
  const bare = text.replace(/^region\s+/i, "");
  const named = shown.filter((c) => c.name !== "" && c.name.replace(/^region\s+/i, "") === bare);
  return named.length === 1 ? named[0] : undefined;
}
