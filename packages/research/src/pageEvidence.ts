import type { Page } from "playwright";
import { z } from "zod";
import type { Link } from "./navigator.js";

const TEXT_CAP = 8_000;
const JSON_LD_CAP = 3_000;
const MAX_LINKS = 400;

const RawSchema = z.object({
  title: z.string(),
  text: z.string(),
  jsonLd: z.array(z.string()),
  links: z.array(z.object({ url: z.string(), text: z.string() })),
});

const READ_PAGE = `({
  title: document.title,
  text: document.body ? document.body.innerText : "",
  jsonLd: [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent || ""),
  links: [...document.querySelectorAll("a[href]")].slice(0, ${MAX_LINKS}).map((a) => ({
    url: typeof a.href === "string" ? a.href : "",
    text: (a.innerText || a.title || "").replace(/\\s+/g, " ").trim().slice(0, 200),
  })),
})`;

const PRODUCT = /"@type"\s*:\s*\[?\s*"(Product|ProductGroup|Offer|AggregateOffer)"/;

/** Product/Offer JSON-LD first (most reliable for price and stock), then the visible text. */
export function composeText(jsonLd: readonly string[], visible: string): string {
  const data = jsonLd
    .filter((block) => PRODUCT.test(block))
    .map((block) => block.replace(/\s+/g, " ").trim())
    .join("\n")
    .slice(0, JSON_LD_CAP);
  const body = visible
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
  return [data, body].filter(Boolean).join("\n").slice(0, TEXT_CAP);
}

export async function readPage(
  page: Page,
): Promise<{ url: string; title: string; text: string; links: Link[] }> {
  const raw = RawSchema.parse(await page.evaluate(READ_PAGE));
  return {
    url: page.url(),
    title: raw.title,
    text: composeText(raw.jsonLd, raw.text),
    links: raw.links,
  };
}

const CHALLENGE =
  /captcha|verify (that )?you are (a )?human|are you a robot|bist du ein mensch|sicherheitsabfrage|unusual traffic|access (has been )?denied|zugriff verweigert|just a moment\.\.\./i;
/** A real shop page is long; a short page that talks about captchas is the wall itself. */
const WALL_MAX_CHARS = 1_500;

export function looksBlocked(status: number, page: { title: string; text: string }): boolean {
  if (status === 403 || status === 429) return true;
  return page.text.length < WALL_MAX_CHARS && CHALLENGE.test(`${page.title}\n${page.text}`);
}
