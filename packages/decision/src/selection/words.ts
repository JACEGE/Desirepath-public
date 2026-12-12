const STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "into",
  "then",
  "that",
  "this",
  "from",
  "page",
  "click",
  "open",
  "go",
  "to",
  "in",
  "on",
  "of",
  "an",
  "my",
  "it",
  "is",
  "me",
]);

/** Crude plural/verb ending removal so "pliers" meets "plier"; only for words long enough to survive it. */
function stem(word: string): string {
  return word.length > 4 ? word.replace(/(ing|es|ed|s)$/, "") : word;
}

function split(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 1);
}

/**
 * Words of a text that can carry meaning: lower-cased, no stop words, lightly stemmed. Neighbouring
 * words are also joined ("log in" gives "login") because pages and goals spell those both ways.
 */
export function wordsOf(text: string): Set<string> {
  const raw = split(text);
  const words = new Set<string>();
  raw.forEach((word, i) => {
    if (!STOPWORDS.has(word)) words.add(stem(word));
    const next = raw[i + 1];
    if (next !== undefined) words.add(stem(word + next));
  });
  return words;
}
