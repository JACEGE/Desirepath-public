import { monthOf, readDay } from "./dateText.js";

/** The value a native field takes, or why the text given is not clearly one. */
export type FieldValue = { value: string } | "ambiguous" | "unreadable";

const two = (n: number): string => String(n).padStart(2, "0");
const orUnreadable = (value: string | undefined): FieldValue =>
  value === undefined ? "unreadable" : { value };

function date(text: string): FieldValue {
  const day = readDay(text);
  if (day === "ambiguous") return day;
  return orUnreadable(
    day && `${String(day.year).padStart(4, "0")}-${two(day.month)}-${two(day.day)}`,
  );
}

/** 14 or 2 pm as an hour of the day. */
function hourOf(digits: string, half: string | undefined): number | undefined {
  const hour = Number(digits);
  if (half === undefined) return hour <= 23 ? hour : undefined;
  if (hour < 1 || hour > 12) return undefined;
  return (hour % 12) + (half.toLowerCase() === "p" ? 12 : 0);
}

const TIME = /^(\d{1,2})(?::([0-5]\d)(?::([0-5]\d))?)?\s*(?:([ap])\.?m\.?|(uhr|h))?$/i;

/** 14:30, 14:30:15, 2 pm, 2:30 p.m., 14 Uhr, 14:30 Uhr. */
function time(text: string): string | undefined {
  const [, digits = "", minutes, seconds, half, clock] = TIME.exec(text) ?? [];
  // "14" alone may be anything.
  const clear = [minutes, half, clock].some((part) => part !== undefined);
  const hour = clear ? hourOf(digits, half) : undefined;
  if (hour === undefined) return undefined;
  const rest = Number(seconds ?? 0) === 0 ? "" : `:${seconds}`;
  return `${two(hour)}:${minutes ?? "00"}${rest}`;
}

/** A date and a time, with "T", a comma, "at" or a space between. */
function moment(text: string): FieldValue {
  const found =
    /^(.*\d)(?:T|,?\s+(?:at\s+|um\s+)?)(\d{1,2}(?::\d{2}.*|\s*[ap]\.?m\.?|\s*uhr))$/i.exec(text);
  const clock = time(found?.[2] ?? "");
  const day = date(found?.[1] ?? "");
  if (typeof day === "string" || clock === undefined) {
    return day === "ambiguous" ? day : "unreadable";
  }
  return { value: `${day.value}T${clock}` };
}

/** 2027-06, 06/2027, June 2027. */
function month(text: string): string | undefined {
  const [, first = "", second = ""] = /^([\p{L}\d]+\.?)[\s/.-]+(\d+)$/u.exec(text) ?? [];
  const [year, part] = /^\d{4}$/.test(first) ? [first, second] : [second, first];
  const number = /^\d{1,2}$/.test(part) ? Number(part) : monthOf(part);
  if (!/^\d{4}$/.test(year) || !number || number > 12) return undefined;
  return `${year}-${two(number)}`;
}

/** 2027-W24, week 24 2027, KW 24/2027. */
function week(text: string): string | undefined {
  const yearFirst = /^(\d{4})[\s-]*(?:w|week|kw)\s*(\d{1,2})$/i.exec(text);
  const weekFirst = /^(?:w|week|kw)\s*(\d{1,2})[\s,/-]+(?:of\s+)?(\d{4})$/i.exec(text);
  const year = yearFirst?.[1] ?? weekFirst?.[2];
  const number = Number(yearFirst?.[2] ?? weekFirst?.[1]);
  return year && number >= 1 && number <= 53 ? `${year}-W${two(number)}` : undefined;
}

function color(text: string): string | undefined {
  const digits = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(text)?.[1]?.toLowerCase();
  if (!digits) return undefined;
  return `#${digits.length === 6 ? digits : digits.replace(/./g, "$&$&")}`;
}

/** Converts a commonly written value into what a native field of this type takes. */
export function toFieldValue(type: string, written: string): FieldValue {
  const text = written.trim();
  if (text === "") return { value: "" };
  switch (type) {
    case "date":
      return date(text);
    case "datetime-local":
      return moment(text);
    case "time":
      return orUnreadable(time(text));
    case "month":
      return orUnreadable(month(text));
    case "week":
      return orUnreadable(week(text));
    case "color":
      return orUnreadable(color(text));
    default:
      return { value: text };
  }
}
