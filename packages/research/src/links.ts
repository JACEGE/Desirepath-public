import type { Item } from "./input.js";
import type { Link } from "./navigator.js";

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [];
const withoutHash = (url: string) => url.split("#")[0] ?? url;

/** Share of the words of the best fitting name (or alternative) that a link mentions. */
function score(link: Link, item: Item): number {
  const said = new Set(words(`${link.text} ${decodeURI(link.url)}`));
  return Math.max(
    ...[item.name, ...item.alternatives].map((name) => {
      const wanted = words(name);
      return wanted.filter((w) => said.has(w)).length / Math.max(1, wanted.length);
    }),
  );
}

/** Same-shop links that look like further offers of the item, best first. */
export function offerLinks(
  links: readonly Link[],
  item: Item,
  page: { url: string; visited: ReadonlySet<string> },
): string[] {
  const host = new URL(page.url).host;
  const ranked = links
    .filter((link) => URL.canParse(link.url) && new URL(link.url).host === host)
    .map((link) => ({ url: withoutHash(link.url), score: score(link, item) }))
    .filter((l) => l.score >= 0.6 && !page.visited.has(l.url))
    .sort((a, b) => b.score - a.score);
  return [...new Set(ranked.map((l) => l.url))];
}

const SHIPPING = /versand|shipping|liefer|delivery/i;

/** The shop's page about shipping costs and delivery times, if this page links one. */
export function shippingLink(links: readonly Link[], pageUrl: string): string | undefined {
  const host = new URL(pageUrl).host;
  return links.find(
    (l) => URL.canParse(l.url) && new URL(l.url).host === host && SHIPPING.test(l.text),
  )?.url;
}
