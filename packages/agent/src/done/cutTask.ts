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
export function cutTask(task: string): string[] {
  const quotes: string[] = [];
  const kept = task.replace(QUOTED, (quote) => `\uE000${quotes.push(quote) - 1}\uE000`);
  return kept
    .split(SENTENCE_END)
    .flatMap((sentence) => sentence.split(COMMA))
    .flatMap((clause) => clause.split(AND))
    .map((part) => part.replace(/\uE000(\d+)\uE000/g, (_, index) => quotes[Number(index)] ?? ""))
    .map((part) => part.trim().replace(/[.;,]+$/, ""))
    .filter((part) => wordsOf(part).length > 0)
    .slice(0, MAX_PARTS);
}
