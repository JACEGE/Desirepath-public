import { monthOf } from "./dateText.js";

/** What a typed text is made of: the words of the task, words of the planner, or a number found elsewhere. */
export type TextOrigin = "task" | "words" | "number";

const isNumber = (token: string): boolean => /^\d/.test(token);
const plain = (number: string): string => number.replace(/^0+(?=\d)/, "");

function tokensOf(text: string): string[] {
  const tokens =
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{M}]+|\d+/gu) ?? [];
  return tokens.map((token) => (isNumber(token) ? plain(token) : token));
}

/** The same signs in other groups: "1250" for "1,250", "DE8937040044" for "DE89 3704 0044". */
function isRegrouped(text: string, task: string): boolean {
  const signs = text.match(/[\p{L}\p{M}\d]/gu) ?? [];
  if (signs.length < 4 || signs.length > task.length) return false;
  const written = signs.join("[^\\p{L}\\d]{0,3}");
  return new RegExp(`(?<![\\p{L}\\d])${written}(?![\\p{L}\\d])`, "iu").test(task);
}

/** Tells whether a text that was typed once can be typed again when the same task comes back. */
export function textOrigin(text: string, task: string): TextOrigin {
  if (task.toLowerCase().includes(text.toLowerCase())) return "task";
  const typed = tokensOf(text);
  // "May" and "ago" are words, too, and months only in a text with other numbers in it.
  const isDate = typed.filter(isNumber).length > 1;
  const formsOf = (token: string): string[] => {
    const month = isDate && !isNumber(token) ? monthOf(token) : undefined;
    return month === undefined ? [token] : [token, String(month)];
  };
  const known = new Set(tokensOf(task).flatMap(formsOf));
  const strange = typed.filter((token) => !formsOf(token).some((form) => known.has(form)));
  if (strange.length === 0 || isRegrouped(text, task)) return "task";
  return strange.some(isNumber) ? "number" : "words";
}
