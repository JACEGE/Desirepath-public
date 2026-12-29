import { monthOf, readDay } from "./dateText.js";

const isNumber = (token: string): boolean => /^\p{N}/u.test(token);
const plain = (number: string): string => number.replace(/^0+(?=\d)/, "");

function tokensOf(text: string): string[] {
  const written = text.normalize("NFKC").toLowerCase();
  const tokens = written.match(/[\p{L}\p{M}]+|\p{N}+/gu) ?? [];
  return tokens.map((token) => (isNumber(token) ? plain(token) : token));
}

/** The same signs in other groups: "1250" for "1,250", "DE8937040044" for "DE89 3704 0044". */
function isRegrouped(text: string, task: string): boolean {
  const signs = text.match(/[\p{L}\p{M}\p{N}]/gu) ?? [];
  if (signs.length < 4 || signs.length > task.length) return false;
  const written = signs.join("[^\\p{L}\\p{N}]{0,3}");
  return new RegExp(`(?<![\\p{L}\\p{N}-])${written}(?![\\p{L}\\p{N}])`, "iu").test(task);
}

/** The day the task names, in the way a field wants it: "2026-12-24" for "24 December 2026". */
function isDayOf(text: string, task: string): boolean {
  if (readDay(text) === undefined) return false;
  const numbersIn = (tokens: readonly string[]): string[] =>
    tokens.map((token) => (isNumber(token) ? token : String(monthOf(token))));
  const named = new Set(numbersIn(tokensOf(task)));
  return numbersIn(tokensOf(text)).every((number) => named.has(number));
}

/**
 * Whether a text says nothing but what the task says, however it is written. Only then a repeat may type it
 * again: anything else was read off a page, worked out, chosen, or taken from the day of the run.
 */
export function isFromTask(text: string, task: string): boolean {
  if (text.trim() === "") return false;
  if (task.toLowerCase().includes(text.toLowerCase())) return true;
  if (isRegrouped(text, task) || isDayOf(text, task)) return true;
  const typed = tokensOf(text);
  const asked = new Set(tokensOf(task));
  // Numbers alone may be put together to something else: 9:30 for "30 minutes before 10".
  return typed.some((token) => !isNumber(token)) && typed.every((token) => asked.has(token));
}
