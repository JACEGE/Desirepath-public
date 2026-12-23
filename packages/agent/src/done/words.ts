/** Too common to tell what a part of a task is about. */
const COMMON = new Set(
  (
    "a an the and or of in on at to for from by with as is are was be been has have had do does did it its " +
    "this that these those then so also already now please i you we my your our me all"
  ).split(" "),
);

export function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}#]+/gu) ?? [];
}

export function contentWords(text: string): string[] {
  return wordsOf(text).filter((word) => !COMMON.has(word));
}

/** Same word, or the same but for its ending ("start", "started"). */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const shorter = Math.min(a.length, b.length);
  if (shorter < 4 || /\d/.test(a + b)) return false;
  const stem = Math.max(4, shorter - 2);
  return a.slice(0, stem) === b.slice(0, stem);
}

/** How many of `words` the text has, endings aside. */
export function countShared(words: readonly string[], text: string): number {
  const other = wordsOf(text);
  return words.filter((word) => other.some((o) => sameWord(word, o))).length;
}

/** Where the words stand next to each other in the source, from `start` on; -1 = nowhere. */
export function indexOfPhrase(
  source: readonly string[],
  phrase: readonly string[],
  start = 0,
): number {
  if (phrase.length === 0) return -1;
  for (let at = start; at + phrase.length <= source.length; at++) {
    if (phrase.every((word, i) => source[at + i] === word)) return at;
  }
  return -1;
}
