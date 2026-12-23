/** Values with fewer letters and digits only count as whole words: they occur in ordinary ones. */
const MIN_INSIDE = 4;
/** What a page may put between the characters of a value ("4242 4242", "+49 (0) 30"). */
const GAP = String.raw`[^\p{L}\p{N}]{0,3}`;
const LETTER = String.raw`[\p{L}\p{N}]`;

const escape = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/]/g, String.raw`\$&`);
const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

function pattern(value: string): RegExp {
  const letters = [...value.replace(/[^\p{L}\p{N}]/gu, "")];
  const encoded = escape(encodeURIComponent(value));
  const form = encoded.replaceAll("%20", String.raw`(?:%20|\+)`);
  if (letters.length < MIN_INSIDE) {
    return new RegExp(`(?<!${LETTER})(?:${escape(value)}|${form})(?!${LETTER})`, "giu");
  }
  return new RegExp(`${form}|${letters.join(GAP)}`, "giu");
}

/**
 * Puts `$name` in place of a variable's value in everything a script gives back, also when the
 * page shows it in other case, spacing or encoding.
 */
export class ValueMask {
  private readonly known: { name: string; value: string; pattern: RegExp }[];

  constructor(variables: Readonly<Record<string, string>>) {
    this.known = Object.entries(variables)
      .filter(([, value]) => value.trim() !== "")
      .sort(([, a], [, b]) => b.length - a.length)
      .map(([name, value]) => ({ name, value, pattern: pattern(value.trim()) }));
  }

  text(text: string): string {
    return this.known.reduce((out, k) => out.replace(k.pattern, () => `$${k.name}`), text);
  }

  /** The content of a field: also a part of a value (cut off, or one digit per box) is hidden. */
  field(content: string): string {
    const part = plain(content);
    const whole = part === "" ? undefined : this.known.find((k) => plain(k.value).includes(part));
    if (!whole) return this.text(content);
    return plain(whole.value) === part ? `$${whole.name}` : `(hidden: a part of $${whole.name})`;
  }

  holds(text: string): boolean {
    return this.text(text) !== text;
  }
}
