import type { SelectOptions } from "@desirepath/core";

/** Values with fewer letters and digits only count as whole words: they occur in ordinary ones. */
const MIN_INSIDE = 4;
/** Shorter values ("2", "DE", "M") are no secret by themselves, and hiding them would blank out ordinary text. */
const MIN_HIDDEN = 3;
/** Names of variables whose value is hidden however short it is. */
const SECRET_NAME = /pass|pwd|secret|token|code|cvc|cvv|otp|^pin|pin$/i;
/** Texts from a page are cut at a fixed length; none of the limits is lower than this. */
const MIN_CUT = 55;
/** What a page or an address may put between the characters of a value ("4242 4242", "%2B"). */
const GAP = String.raw`(?:%[0-9a-f]{2}|[^\p{L}\p{N}]){0,3}`;
const LETTER = String.raw`[\p{L}\p{N}]`;
const isLetter = new RegExp(LETTER, "u");

const escape = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/]/g, String.raw`\$&`);
const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const oneOf = (forms: readonly string[]): string => `(?:${[...new Set(forms)].join("|")})`;

/** One character as itself, URL-encoded, and an accented letter also as its base letter. */
function formOf(char: string): string {
  if (/\s/.test(char)) return String.raw`(?:\s|%20|\+)`;
  if (/\p{Cs}/u.test(char)) return char;
  const base = char.normalize("NFD").replace(/\p{M}/gu, "");
  const accented = isLetter.test(char) && base !== char && base !== "";
  return oneOf([
    escape(char),
    escape(encodeURIComponent(char)),
    ...(accented ? [String.raw`${base}\p{M}*`] : []),
  ]);
}

const sequence = (chars: readonly string[]): string => chars.map(formOf).join("");
const optional = (signs: readonly string[]): string =>
  signs.length === 0 ? "" : `(?:${sequence(signs)})?`;

/** Between two letters: the value's own signs there, however many, or what a page may put instead. */
const between = (signs: readonly string[]): string =>
  signs.length === 0 ? GAP : `(?:${sequence(signs)}|${GAP})`;

function pattern(value: string): string {
  const chars = [...value];
  const at = chars.flatMap((c, i) => (isLetter.test(c) ? [i] : []));
  if (at.length < MIN_INSIDE) return `(?<!${LETTER})${sequence(chars)}(?!${LETTER})`;
  const letters = at.map((i, k) => {
    const next = at[k + 1];
    const signs = next === undefined ? "" : between(chars.slice(i + 1, next));
    return formOf(chars[i] ?? "") + signs;
  });
  const after = chars.slice((at.at(-1) ?? 0) + 1);
  return optional(chars.slice(0, at[0])) + letters.join("") + optional(after);
}

/** The beginning of a value at the end of a text that was cut off there. */
function cutPattern(value: string): RegExp | undefined {
  const letters = [...value].filter((c) => isLetter.test(c)).map(formOf);
  if (letters.length <= MIN_INSIDE) return undefined;
  const more = letters.slice(MIN_INSIDE).reduceRight((rest, l) => `(?:${GAP}${l}${rest})?`, "");
  const start = letters.slice(0, MIN_INSIDE).join(GAP);
  return new RegExp(`(?<!${LETTER})${start}${more}${GAP}$`, "iu");
}

type Known = { name: string; value: string; cut: RegExp | undefined };
export type Span = { start: number; end: number };

/**
 * Puts a variable's name in place of its value in every text that leaves the agent, also when the page
 * shows the value in other case, spacing or encoding. Names already put in stay names.
 */
export class ValueMask {
  private readonly known: Known[];
  private readonly all: RegExp;
  private readonly shown: RegExp;

  constructor(
    variables: Readonly<Record<string, string>>,
    private readonly show: (name: string) => string = (name) => `$${name}`,
  ) {
    this.known = Object.entries(variables)
      .map(([name, value]) => ({ name, value: value.normalize("NFC").trim() }))
      .filter(({ value }) => value !== "")
      .sort((a, b) => b.value.length - a.value.length)
      .map((k) => ({ ...k, cut: cutPattern(k.value) }));
    const names = this.known.map((k) => escape(k.name)).join("|");
    const token = String.raw`%(?:${names})%|\$(?:${names})(?![\p{L}\p{N}_])`;
    this.all = new RegExp([token, ...this.known.map((k) => `(${this.find(k)})`)].join("|"), "giu");
    this.shown = new RegExp(String.raw`%(${names})%|\$(${names})(?![\p{L}\p{N}_])`, "gu");
  }

  /** No variable has a value: every text stays as it is. */
  get empty(): boolean {
    return this.known.length === 0;
  }

  text(text: string): string {
    if (this.empty) return text;
    const out = text.replace(this.all, (found: string, ...groups: unknown[]) => {
      const which = this.known.findIndex((_, i) => groups[i] !== undefined);
      return this.shownAs(which) ?? this.inOwnWay(found);
    });
    if (text.length < MIN_CUT) return out;
    return this.known.reduce(
      (o, k) => (k.cut ? o.replace(k.cut, () => this.show(k.name)) : o),
      out,
    );
  }

  /** `%name%` of another mask as this one writes it, so that a model reads one notation only. */
  private inOwnWay(token: string): string {
    const name = token.startsWith("%") ? this.named(token) : undefined;
    return name === undefined ? token : this.show(name);
  }

  /** Where in the text a value stands. */
  spans(text: string): Span[] {
    if (this.empty) return [];
    return [...text.matchAll(this.all)]
      .filter((m) => m.slice(1).some((group) => group !== undefined))
      .map((m) => ({ start: m.index, end: m.index + m[0].length }));
  }

  /** The real text of what a model wrote with the names it was shown. */
  reveal(text: string): string {
    if (this.empty) return text;
    return text.replace(this.shown, (found: string, percent?: string, dollar?: string) => {
      const name = percent ?? dollar;
      return this.known.find((k) => k.name === name)?.value ?? found;
    });
  }

  /** The variable whose name is all the text says. */
  named(text: string): string | undefined {
    return this.known.find(({ name }) => text === `%${name}%` || text === `$${name}`)?.name;
  }

  /** The content of a field: also a part of a value (cut off, or one digit per box) is hidden. */
  field(content: string): string {
    const part = plain(content);
    const whole = part === "" ? undefined : this.known.find((k) => plain(k.value).includes(part));
    if (!whole) return this.text(content);
    const name = this.show(whole.name);
    return plain(whole.value) === part ? name : `(hidden: a part of ${name})`;
  }

  /** What a select shows: chosen by its code ("DE"), the option's text says the same as the value. */
  options(options: SelectOptions): SelectOptions {
    const { chosen, offered, unavailable, more } = options;
    const hide = (texts: string[]) => texts.map((text) => this.text(text));
    const shown = {
      offered: hide(offered),
      more,
      ...(unavailable && { unavailable: hide(unavailable) }),
    };
    if (!chosen) return shown;
    const code = chosen.value.trim().toLowerCase();
    const whole = this.known.find((k) => k.value.trim().toLowerCase() === code);
    const text = whole ? this.show(whole.name) : this.text(chosen.text);
    return { ...shown, chosen: { text, value: "" } };
  }

  holds(text: string): boolean {
    return this.text(text) !== text;
  }

  private shownAs(index: number): string | undefined {
    const known = this.known[index];
    return known && this.show(known.name);
  }

  /** A pattern that never matches for a value that is not hidden, so that groups and values stay in step. */
  private find({ name, value }: { name: string; value: string }): string {
    const hidden = [...value].length >= MIN_HIDDEN || SECRET_NAME.test(name);
    return hidden ? pattern(value) : "(?!)";
  }
}
