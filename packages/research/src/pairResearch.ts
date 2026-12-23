import { isEligible } from "./eligibility.js";
import type { OfferExtractor } from "./extractor.js";
import type { IsoDate } from "./holidays.js";
import type { Item, ResearchInput, Shop } from "./input.js";
import { offerLinks, shippingLink } from "./links.js";
import type { Navigator, Visit } from "./navigator.js";
import type { Offer } from "./offer.js";

export type PairDeps = {
  navigator: Navigator;
  extractor: OfferExtractor;
  today: IsoDate;
  signal: AbortSignal;
};

export type PairOutcome = { status: "ok" | "blocked" | "failed"; reason: string; offers: Offer[] };

export function goalFor(item: Item): string {
  const facts = item.mustHave.length > 0 ? ` It must be: ${item.mustHave.join("; ")}.` : "";
  const other = item.alternatives.length > 0 ? ` Also fine: ${item.alternatives.join("; ")}.` : "";
  return (
    `Search for "${item.name}" and open the product page of the best matching offer.${facts}${other}` +
    " Only look: never add anything to a cart, never log in, never order."
  );
}

/** The last two labels of the host: "de.shop.com" and "www.shop.com" are one shop. */
const site = (url: string) => new URL(url).hostname.split(".").slice(-2).join(".");
const sameSite = (a: string, b: string) => site(a) === site(b);

/** The outcome when the first visit already ended at a block or outside the shop. */
function nothingToRead(visit: Visit, shop: Shop): PairOutcome | undefined {
  if (visit.blocked) return { status: "blocked", reason: visit.reason, offers: [] };
  if (sameSite(visit.page.url, shop.startUrl)) return undefined;
  return { status: "ok", reason: "no product page found (ended on another site)", offers: [] };
}

/** Looks one item up in one shop. Remembers each shop's shipping page. */
export class PairResearch {
  private readonly shippingTexts = new Map<string, string>();

  constructor(
    private readonly input: ResearchInput,
    private readonly deps: PairDeps,
  ) {}

  async run(item: Item, shop: Shop): Promise<PairOutcome> {
    const { navigator, signal } = this.deps;
    const offers: Offer[] = [];
    const first = await navigator.visit({ url: shop.startUrl, goal: goalFor(item), signal });
    const nothing = nothingToRead(first, shop);
    if (nothing) return nothing;
    const visited = new Set([shop.startUrl, first.page.url]);
    const queue: string[] = [];
    let visit: Visit | undefined = first;
    let opened = 0;
    while (visit) {
      const offer = await this.read(item, shop, visit);
      if (offer) offers.push(offer);
      // A result list is no offer of its own and does not use up the limit.
      opened += offer ? 1 : 0;
      queue.push(...offerLinks(visit.links, item, { url: visit.page.url, visited }));
      visit = undefined;
      const max = this.input.limits.maxOffersPerItemAndShop;
      while (!visit && opened < max && visited.size < 2 + max * 2) {
        const url = queue.shift();
        if (url === undefined) break;
        if (visited.has(url)) continue;
        visited.add(url);
        const next = await navigator.visit({ url, signal });
        if (next.blocked) return { status: "blocked", reason: next.reason, offers };
        visit = next;
      }
    }
    const reason = offers.length > 0 ? "read" : `no product page found (${first.reason})`;
    return { status: "ok", reason, offers };
  }

  /** The offer on a page; asks again with the shop's shipping page when that could complete it. */
  private async read(item: Item, shop: Shop, visit: Visit): Promise<Offer | null> {
    const { extractor, today, signal } = this.deps;
    const request = {
      item,
      destination: this.input.destination,
      today,
      page: visit.page,
      signal,
    };
    const offer = await extractor.extract(request);
    if (!offer || isEligible(offer, item, this.input.latestDelivery)) return offer;
    if (offer.shippingEur !== null && offer.latestDate !== null) return offer;
    if (offer.matches.includes("no")) return offer;
    const shippingText = await this.shippingText(shop, visit);
    if (shippingText === undefined) return offer;
    return (await extractor.extract({ ...request, shippingText })) ?? offer;
  }

  private async shippingText(shop: Shop, visit: Visit): Promise<string | undefined> {
    const known = this.shippingTexts.get(shop.name);
    if (known !== undefined) return known;
    const url = shippingLink(visit.links, visit.page.url);
    if (url === undefined) return undefined;
    const page = await this.deps.navigator.visit({ url, signal: this.deps.signal });
    if (page.blocked) return undefined;
    this.shippingTexts.set(shop.name, page.page.text);
    return page.page.text;
  }
}
