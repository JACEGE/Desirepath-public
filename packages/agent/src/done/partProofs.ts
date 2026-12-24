import type { HistoryEntry, PartProof } from "@desirepath/core";
import { statusLabels } from "@desirepath/decision";
import { worked } from "./doneSteps.js";
import { type Shown, whereShown } from "./shown.js";

const WORDS_PER_PIECE = 10;
const MAX_PIECES = 40;
const SENTENCE = /(?<=[.!?。！？])\s+|\s+[|·•]\s+/u;

/**
 * What the run can be proved with: steps that verifiably did something, words that were not on the page
 * when the run began, and controls that say what state they are in.
 */
export function partProofs(args: {
  now: Shown;
  start: Shown | undefined;
  steps: readonly HistoryEntry[];
}): PartProof[] {
  const { now, start } = args;
  const steps = args.steps.flatMap((step, i): PartProof[] =>
    worked(step) ? [{ kind: "step", step: i + 1 }] : [],
  );
  const texts = [...piecesOf(now), ...statesOf(now)];
  const fresh = [...new Set(texts)].filter((text) => !(start && whereShown(start, text)));
  return [
    ...steps,
    ...fresh.slice(0, MAX_PIECES).map((text): PartProof => ({ kind: "page", text })),
  ];
}

/** A message is kept apart from the text around it: it will be gone soon. */
function piecesOf({ page }: Shown): string[] {
  const { alerts = "", dialog, text, title } = page;
  const rest = alerts === "" ? [text] : text.split(alerts);
  return [alerts, dialog?.text ?? "", title, ...rest].flatMap((block) =>
    block.split(SENTENCE).flatMap(cutLong),
  );
}

/** Tables and lists come without sentence ends. */
function cutLong(sentence: string): string[] {
  const words = sentence.split(/\s+/).filter(Boolean);
  const count = Math.ceil(words.length / WORDS_PER_PIECE);
  return Array.from({ length: count }, (_, i) =>
    words.slice(i * WORDS_PER_PIECE, (i + 1) * WORDS_PER_PIECE).join(" "),
  );
}

function statesOf({ candidates }: Shown): string[] {
  return candidates
    .filter((c) => c.name !== "" && c.status?.checked !== undefined)
    .map((c) => [c.name, c.role, ...statusLabels(c.status)].join(" "));
}
