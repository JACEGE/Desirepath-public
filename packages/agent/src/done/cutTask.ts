import type { TaskPart } from "@desirepath/core";
import { wordsOf } from "./words.js";

const QUOTED = /"[^"]*"|“[^”]*”|„[^“”]*[“”]|«[^»]*»|'[^']{2,}'(?!\w)/gu;
/** "19. Juli" goes on after its dot, and so does "approx. two". */
const SENTENCE_END = /(?<=[!?;]|(?<!(?<!\d)\d{1,2})\.)\s+(?!\p{Ll})|(?<=;)\s+|(?<=[。！？；])|\n+/u;
/** "June 12, 2027" is one date. */
const COMMA = /,\s+(?!\d{4}(?!\d))|[，、]/u;
/**
 * "And" and "then" in some languages. Not needed: a part that holds two wishes is only checked less
 * closely.
 */
const AND = /\s+(?:and|then|und|dann|et|puis|y|luego|e|poi|depois)\s+(?!(?<=\d\s+\S+\s+)\d)/iu;
const MAX_PARTS = 40;

/** The task cut where another wish may begin; quoted text stays whole. */
export function cutTask(task: string): TaskPart[] {
  const quotes: string[] = [];
  const kept = task.replace(QUOTED, (quote) => `\uE000${quotes.push(quote) - 1}\uE000`);
  const restored = (text: string) =>
    text.replace(/\uE000(\d+)\uE000/g, (_, index) => quotes[Number(index)] ?? "");
  return kept
    .split(SENTENCE_END)
    .flatMap((sentence) => within(restored(sentence), cutSentence(sentence).map(restored)))
    .slice(0, MAX_PARTS);
}

const cutSentence = (sentence: string): string[] =>
  sentence.split(COMMA).flatMap((clause) => clause.split(AND));

function within(sentence: string, pieces: readonly string[]): TaskPart[] {
  let end = 0;
  return pieces
    .map((piece) => piece.trim().replace(/[.;,]+$/, ""))
    .filter((text) => wordsOf(text).length > 0)
    .map((text) => {
      const start = sentence.indexOf(text, end);
      end = start + text.length;
      return { text, before: sentence.slice(0, start), after: sentence.slice(end) };
    });
}
