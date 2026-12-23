import { wordsOf } from "./words.js";

const SORTING =
  /\b(?:sort\w*|order(?:ed)? by|in \w+ order|ascending|descending)\b|\b(?:highest|lowest|largest|smallest|biggest|cheapest|newest|latest|oldest|earliest|longest|shortest|most \w+|least \w+)\b(?:\s+\w+){0,2}\s+first\b/i;
/** An order by something the page usually does not show, so there are no values to compare. */
const HIDDEN_KEY = /\b(?:popular\w*|relevan\w*|recommend\w*|trending|best\w*)\b/i;
const DOWN =
  /\bhigh\w*\s*(?:to|-|–|→)\s*low|\bdesc|\bz\s*(?:to|-|–|→)\s*a\b|\b(?:highest|largest|biggest|newest|latest|most \w+)\b/i;
const UP =
  /\blow\w*\s*(?:to|-|–|→)\s*high|\basc|\ba\s*(?:to|-|–|→)\s*z\b|\b(?:lowest|smallest|cheapest|oldest|earliest|least \w+)\b/i;

export const asksForOrder = (text: string): boolean => SORTING.test(text) && !HIDDEN_KEY.test(text);

/** 1 = small to large, -1 = the other way; undefined = the task leaves it open. */
export function directionOf(text: string): 1 | -1 | undefined {
  const [down, up] = [DOWN.test(text), UP.test(text)];
  if (down === up) return undefined;
  return down ? -1 : 1;
}

const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?";
const NAMED_DATE = new RegExp(
  `^(?:${MONTH} \\d{1,2},? \\d{4}|\\d{1,2}\\.? ${MONTH},? \\d{4})$`,
  "i",
);
const AGE = /^(an?|\d+)\s*(s|m|h|d|w|mo|y)[a-z]*\.?\s+ago$/i;
const SECONDS: Readonly<Record<string, number>> = {
  s: 1,
  m: 60,
  h: 3600,
  d: 86_400,
  w: 604_800,
  mo: 2_592_000,
  y: 31_536_000,
};
const NUMBER = /^[^\d\s.,-]{0,3}\s?-?\d[\d.,]*\s?[^\d\s]{0,3}$/;

/** The values a proof lists. The comma inside "Jan 3, 2024" or "1,200" separates nothing. */
export function listedValues(proof: string): string[] {
  const parts = proof
    .replace(/^["'“”]+|["'“”]+$/g, "")
    .split(/,\s+|;\s*|\s*\|\s*|\s+(?:>|<|→|->|then)\s+/)
    .map((v) => v.replace(/^["'“”]+|["'“”.…]+$/g, "").trim())
    .filter(Boolean);
  return parts.reduce<string[]>((out, value) => {
    const joined = `${out.at(-1)}, ${value}`;
    if (/^\d{4}$/.test(value) && NAMED_DATE.test(joined)) out[out.length - 1] = joined;
    else out.push(value);
    return out;
  }, []);
}

function numberOf(value: string): number {
  const digits = value.replace(/[^\d.,-]/g, "");
  // The last separator is the decimal one unless three digits follow it.
  const plain = /[.,]\d{3}$/.test(digits)
    ? digits.replace(/[.,]/g, "")
    : digits.replace(/[.,](?=.*[.,])/g, "").replace(",", ".");
  return Number(plain);
}

/** Later is larger, as with dates. "min" and "month" both begin with an m. */
function ageOf([text, count = "", unit = ""]: RegExpExecArray): number {
  const size = SECONDS[/\bmo|\dmo/i.test(text) ? "mo" : unit.toLowerCase()] ?? 1;
  return -(Number(count) || 1) * size;
}

/** Every way to read the values; a date like 03/04/2024 has two. */
function readings(values: readonly string[]): (string | number)[][] {
  if (values.every((v) => NUMBER.test(v))) return [values.map(numberOf)];
  const parts = values.map((v) => /^(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})$/.exec(v)?.slice(1));
  if (parts.every((p) => p !== undefined)) {
    const dates = parts.map((p) => p.map(Number));
    const key = (y = 0, m = 0, d = 0) => y * 10_000 + m * 100 + d;
    if (parts.every((p) => p[0]?.length === 4)) return [dates.map(([y, m, d]) => key(y, m, d))];
    return [dates.map(([d, m, y]) => key(y, m, d)), dates.map(([m, d, y]) => key(y, m, d))];
  }
  const ages = values.map((v) => AGE.exec(v));
  if (ages.every((age) => age !== null)) return [ages.map(ageOf)];
  if (values.every((v) => NAMED_DATE.test(v))) return [values.map((v) => Date.parse(v))];
  return [values.map((v) => v.toLowerCase())];
}

function compare(a: string | number, b: string | number): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true });
}

/** Whether the values run one way; without a wanted direction either one will do. */
export function runsInOrder(values: readonly string[], direction: 1 | -1 | undefined): boolean {
  const ways = direction === undefined ? ([1, -1] as const) : [direction];
  return readings(values).some((keys) =>
    ways.some((way) =>
      keys.every((key, i) => {
        const before = keys[i - 1];
        return before === undefined || compare(before, key) * way <= 0;
      }),
    ),
  );
}

/** Same kind of value: "$5.00" and "$12.50", but not "5" and "$5.00". */
const kindOf = (value: string): string =>
  value.replace(/\d[\d.,]*/g, (n) => (/[.,]\d{1,2}$/.test(n) ? "9.9" : "9"));

/**
 * Whether the page lists the values in this order with nothing left out ("more" = it does, but goes on
 * after the only two that are named): values picked here and there
 * could prove any order. Among values of the same kind (all prices of the page) they have to stand
 * at equal distances, as those of a table column do.
 */
export function listsInRow(pageText: string, values: readonly string[]): boolean | "more" {
  if (values.every((v) => /^\S*\d\S*$/.test(v))) {
    const kinds = new Set(values.map(kindOf));
    const all = pageText
      .split(/\s+/)
      .map((v) => v.replace(/^[("']+|[)"',.;:]+$/g, ""))
      .filter((v) => kinds.has(kindOf(v)));
    const last = values.length - 1;
    let more = false;
    for (let gap = 1; gap * last < all.length; gap++) {
      for (let start = 0; start + gap * last < all.length; start++) {
        if (!values.every((v, i) => all[start + gap * i] === v)) continue;
        if (values.length > 2 || start + gap * 2 >= all.length) return true;
        more = true;
      }
    }
    return more && "more";
  }
  const source = ` ${wordsOf(pageText).join(" ")} `;
  let from = 0;
  return values.every((value) => {
    const phrase = ` ${wordsOf(value).join(" ")} `;
    const at = source.indexOf(phrase, from);
    from = at + phrase.length - 1;
    return at >= 0;
  });
}
