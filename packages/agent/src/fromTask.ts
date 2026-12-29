import { monthOf, readDay } from "./dateText.js";

/** Stand between the numbers of a written day: "24th of December", "24 de diciembre". */
const JOINS = /^(?:st|nd|rd|th|er|of|de)$/;
const BETWEEN_WORDS = "[^\\p{L}\\p{N}]{0,3}";
/** "0176 / 123" is one number, "12, 50" are two. */
const BETWEEN_DIGITS = `(?!, )${BETWEEN_WORDS}`;

const isNumber = (text: string): boolean => /^\p{N}/u.test(text);

/** A number only counts as a whole: "4" is not in "14 May". */
function stands(pattern: string, text: string, task: string): boolean {
  const before = isNumber(text) ? "(?<!\\p{N})" : "";
  const after = /\p{N}$/u.test(text) ? "(?!\\p{N})" : "";
  return new RegExp(before + pattern + after, "iu").test(task);
}

const isPart = (text: string, task: string): boolean =>
  stands(text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"), text, task);

/** The same signs in other groups: "1250" for "1,250", "Price (low to high)" for "price, low to high". */
function isRegrouped(text: string, task: string): boolean {
  const signs = text.match(/[\p{L}\p{M}\p{N}]/gu) ?? [];
  if (signs.length < 4 || signs.length > task.length) return false;
  const pattern = signs.reduce((before, sign, i) => {
    const isInNumber = isNumber(sign) && isNumber(signs[i - 1] ?? "");
    return before + (isInNumber ? BETWEEN_DIGITS : BETWEEN_WORDS) + sign;
  });
  return stands(`(?<![\\p{L}\\p{N}-])${pattern}(?![\\p{L}\\p{N}])`, "", task);
}

/** The days a text writes out, each as its three numbers: "24.12.2026", "24th of December 2026". */
function daysIn(text: string): string[] {
  const tokens =
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{M}]+|\p{N}+/gu) ?? [];
  const numbers = tokens
    .filter((token) => !JOINS.test(token))
    .map((token) =>
      isNumber(token) ? token.replace(/^0+(?=\d)/, "") : monthOf(token)?.toString(),
    );
  return numbers.flatMap((_, i) => {
    const three = numbers.slice(i, i + 3);
    return three.length < 3 || three.includes(undefined) ? [] : [three.toSorted().join("-")];
  });
}

function isDayOf(text: string, task: string): boolean {
  if (readDay(text) === undefined) return false;
  const [day = ""] = daysIn(text);
  return daysIn(task).includes(day);
}

/**
 * Whether the task itself says a text, in one piece, however it is written. Only then a repeat may type it
 * again: anything else was read off a page, worked out, chosen, or taken from the day of the run.
 */
export function isFromTask(text: string, task: string): boolean {
  if (text.trim() === "") return false;
  return isPart(text, task) || isRegrouped(text, task) || isDayOf(text, task);
}
