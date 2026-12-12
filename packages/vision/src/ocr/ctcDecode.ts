import type { ReadText } from "./TextReader.js";

/**
 * Greedy CTC decoding of one sequence of class probabilities (`steps` x `classes`, row-major).
 * Class 0 is the blank, classes 1..dict.length the dictionary, and the last one the space.
 * Confidence is the mean probability of the emitted characters (0 when nothing was emitted).
 */
export function ctcDecode(
  probs: Float32Array,
  steps: number,
  classes: number,
  dict: readonly string[],
): ReadText {
  let text = "";
  let sum = 0;
  let count = 0;
  let previous = 0;
  for (let t = 0; t < steps; t++) {
    let best = 0;
    let top = -1;
    for (let c = 0; c < classes; c++) {
      const p = probs[t * classes + c] ?? 0;
      if (p > top) {
        top = p;
        best = c;
      }
    }
    if (best !== 0 && best !== previous) {
      text += best <= dict.length ? (dict[best - 1] ?? "") : " ";
      sum += top;
      count += 1;
    }
    previous = best;
  }
  return { text, confidence: count === 0 ? 0 : sum / count };
}
