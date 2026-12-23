const normalize = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

/** Whether the quote really occurs in the page text (ignoring case and whitespace). */
export function occursIn(quote: string | null, pageText: string): quote is string {
  return (
    quote !== null && normalize(quote) !== "" && normalize(pageText).includes(normalize(quote))
  );
}

/** All numbers in a text, reading both "1.234,56" and "1,234.56". */
export function numbersIn(text: string): number[] {
  return [...text.matchAll(/\d+(?:[.,]\d+)*/g)].map(([raw]) => {
    const decimals = /[.,](\d{1,2})$/.exec(raw);
    const whole = (decimals ? raw.slice(0, decimals.index) : raw).replace(/[.,]/g, "");
    return Number(`${whole}.${decimals?.[1] ?? "0"}`);
  });
}

const FREE = /free|kostenlos|kostenfrei|gratis|versandkostenfrei/i;
const FOREIGN_CURRENCY = /[$£¥]|\b(USD|GBP|CHF|CNY|PLN|CZK)\b/;

/**
 * A money value counts only when its quote is on the page and states that amount in euros; 0 may
 * also be stated as "free". Anything else is dropped (null).
 */
export function quotedAmount(
  value: number | null,
  quote: string | null,
  pageText: string,
): number | null {
  if (value === null || value < 0 || !occursIn(quote, pageText)) return null;
  if (FOREIGN_CURRENCY.test(quote)) return null;
  if (numbersIn(quote).some((n) => Math.abs(n - value) < 0.005)) return value;
  return value === 0 && FREE.test(quote) ? 0 : null;
}
