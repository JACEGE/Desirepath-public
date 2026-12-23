type Day = { year: number; month: number; day: number };

/** "can be read in two ways" is a different problem than "is no date". */
export type DayReading = Day | "ambiguous" | undefined;

const LANGUAGES = ["en", "de", "fr", "es", "it", "nl"];

/** Long month names in lower case, each with its number. */
const MONTHS: readonly (readonly [string, number])[] = LANGUAGES.flatMap((language) => {
  const format = new Intl.DateTimeFormat(language, { month: "long", timeZone: "UTC" });
  return Array.from(
    { length: 12 },
    (_, i) => [format.format(Date.UTC(2024, i, 1)).toLowerCase(), i + 1] as const,
  );
});

/** The month a name or its beginning ("Sept") means in every language that knows it. */
export function monthOf(word: string): number | undefined {
  const start = word.toLowerCase().replace(/\.$/, "");
  if (start.length < 3) return undefined;
  const found = new Set(MONTHS.filter(([name]) => name.startsWith(start)).map(([, n]) => n));
  return found.size === 1 ? [...found][0] : undefined;
}

function checked(year: number, month: number, day: number): Day | undefined {
  const date = new Date(Date.UTC(year, month - 1, day));
  const real = date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real ? { year, month, day } : undefined;
}

/** 14.03.2015, 14/03/2015, 03/14/2015. Dots are written day first wherever they are used. */
function numeric(text: string): DayReading {
  const found = /^(\d{1,2})([./-])(\d{1,2})\2(\d{4})$/.exec(text);
  if (!found) return undefined;
  const [a, b, year] = [Number(found[1]), Number(found[3]), Number(found[4])];
  if (found[2] === ".") return checked(year, b, a);
  const dayFirst = checked(year, b, a);
  const monthFirst = checked(year, a, b);
  return dayFirst && monthFirst && a !== b ? "ambiguous" : (dayFirst ?? monthFirst);
}

/** 12 June 2027, 12. Juni 2027, June 12th, 2027, Sat, 12-Jun-2027. */
function worded(text: string): DayReading {
  const words = text
    .replace(/^\p{L}+\.?,\s*/u, "")
    .replace(/(\d)(?:st|nd|rd|th|er)\b/i, "$1")
    .split(/[\s,-]+|(?<=\d)\.\s*/)
    .filter((w) => w !== "" && !/^(of|de)$/i.test(w));
  const [first = "", second = "", last = ""] = words;
  if (words.length !== 3 || !/^\d{4}$/.test(last)) return undefined;
  const [day, name] = /^\d{1,2}$/.test(first) ? [first, second] : [second, first];
  const month = monthOf(name);
  return month && /^\d{1,2}$/.test(day) ? checked(Number(last), month, Number(day)) : undefined;
}

/** A written date, only when it can be read in one way. */
export function readDay(text: string): DayReading {
  const yearFirst = /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/.exec(text);
  if (yearFirst) return checked(Number(yearFirst[1]), Number(yearFirst[3]), Number(yearFirst[4]));
  return numeric(text) ?? worded(text);
}
