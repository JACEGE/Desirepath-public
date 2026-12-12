/** Longest visible text kept per control (also the schema limit of the stored target). */
export const MAX_VISIBLE_TEXT = 60;

/**
 * OCR output is untrusted page content: it may carry control characters, markup that imitates a
 * prompt section, or a whole paragraph. Keeps letters, digits, spaces and plain punctuation, collapses
 * whitespace and caps the length. The model still sees it only inside the <page> data section.
 */
export function sanitizeText(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/[<>`{}[\]\\|]/g, " ")
    .replace(/[^\p{L}\p{N}\p{P}\p{Zs}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_VISIBLE_TEXT)
    .trim();
}
