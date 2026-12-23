import { addWorkingDays, type IsoDate } from "./holidays.js";

const MONTHS = [
  "jan",
  "feb",
  "mar|mär|mrz",
  "apr",
  "may|mai",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct|okt",
  "nov",
  "dec|dez",
];
const MONTH = String.raw`(${MONTHS.join("|")})[a-zä]*`;
const DAY = String.raw`(\d{1,2})(?:st|nd|rd|th|\.)?`;

const DATE_PATTERNS = [
  { re: /\b(\d{4})-(\d{2})-(\d{2})\b/g, parts: ([y, m, d]: string[]) => [y, m, d] },
  {
    re: /\b(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2}(?!\d))?/g,
    parts: ([d, m, y]: string[]) => [y, m, d],
  },
  {
    re: new RegExp(String.raw`\b${DAY}\s*${MONTH}(?:\s+(\d{4}))?`, "gi"),
    parts: ([d, m, y]: string[]) => [y, m, d],
  },
  {
    re: new RegExp(String.raw`\b${MONTH}\s+${DAY}(?!\d)(?:,?\s+(\d{4}))?`, "gi"),
    parts: ([m, d, y]: string[]) => [y, m, d],
  },
];

const monthNumber = (text: string): number =>
  /^\d+$/.test(text)
    ? Number(text)
    : MONTHS.findIndex((m) => new RegExp(`^(${m})`, "i").test(text)) + 1;

/** A date without a year is the next such day from `today` on. */
function toIso([year, month, day]: (string | undefined)[], today: IsoDate): IsoDate | undefined {
  const m = monthNumber(month ?? "");
  const d = Number(day);
  if (m < 1 || m > 12 || d < 1 || d > 31) return undefined;
  const rest = `${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  if (year) return `${year.length === 2 ? `20${year}` : year}-${rest}`;
  const thisYear = `${today.slice(0, 4)}-${rest}`;
  return thisYear >= today ? thisYear : `${Number(today.slice(0, 4)) + 1}-${rest}`;
}

function datesIn(text: string, today: IsoDate): IsoDate[] {
  return DATE_PATTERNS.flatMap(({ re, parts }) =>
    [...text.matchAll(re)].flatMap((match) => toIso(parts(match.slice(1)), today) ?? []),
  );
}

const UNIT = String.raw`(working\s*days?|business\s*days?|werktag(?:e|en)?|arbeitstag(?:e|en)?|days?|tag(?:e|en)?|weeks?|wochen?)`;
const RANGE = new RegExp(
  String.raw`(?:(\d+)\s*(?:-|–|—|bis|to)\s*)?(\d+)\s*${UNIT}(?![a-zä])`,
  "gi",
);

/** Upper end of "1-3 working days" and the like. Plain days count as working days (late side). */
function workingDaysIn(text: string): number | undefined {
  const counts = [...text.matchAll(RANGE)].map(
    (m) => Number(m[2]) * (/^(week|woche)/i.test(m[3] ?? "") ? 5 : 1),
  );
  return counts.length === 0 ? undefined : Math.max(...counts);
}

/**
 * Latest delivery date a delivery statement promises when ordered `today`: the latest date it names,
 * else the upper end of its day range. null when it says neither.
 */
export function latestDeliveryDate(text: string, today: IsoDate): IsoDate | null {
  const dates = datesIn(text, today).sort();
  const named = dates.at(-1);
  if (named !== undefined) return named;
  const days = workingDaysIn(text);
  return days === undefined ? null : addWorkingDays(today, days);
}
