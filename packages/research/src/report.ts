import { cheapestBasket, type Basket, type Choice } from "./basket.js";
import { isEligible, rejections } from "./eligibility.js";
import type { Item, ResearchInput } from "./input.js";
import type { RunState } from "./runResearch.js";
import type { PairResult } from "./store.js";

const eur = (value: number) => `${value.toFixed(2)} €`;
/** Shop text is untrusted: no table breaks, no Markdown links of its own. */
const cell = (text: string) =>
  text
    .replace(/\s+/g, " ")
    .replace(/[|[\]<>]/g, " ")
    .trim();
const link = (url: string) => `<${url.replace(/[\s<>|]/g, encodeURIComponent)}>`;

function choicesFor(item: Item, results: readonly PairResult[], latest: string): Choice[] {
  return results
    .filter((r) => r.itemId === item.id)
    .flatMap((r) =>
      r.offers.flatMap((offer) =>
        isEligible(offer, item, latest)
          ? [{ itemId: item.id, shop: r.shop, quantity: item.quantity, offer }]
          : [],
      ),
    );
}

function table(input: ResearchInput, basket: Basket): string[] {
  const nonEu = new Set(input.shops.filter((s) => !s.countryIsEu).map((s) => s.name));
  const shipped = new Set<string>();
  const rows = basket.choices.map((c) => {
    const item = input.items.find((i) => i.id === c.itemId);
    const first = !shipped.has(c.shop);
    shipped.add(c.shop);
    const shipping = first ? (basket.shippingByShop.get(c.shop) ?? 0) : 0;
    const goods = c.offer.unitPriceEur * c.quantity;
    const name = `${c.quantity} × ${cell(item?.name ?? c.itemId)}${item?.optional ? " (optional)" : ""}`;
    const shop = `${cell(c.shop)}${nonEu.has(c.shop) ? " (non-EU)" : ""}`;
    const date = `${c.offer.latestDate}: "${cell(c.offer.deliveryText ?? "")}"${c.offer.usedShippingPage ? " (shop's shipping terms read)" : ""}`;
    return `| ${name} | ${shop} | ${link(c.offer.url)} | ${eur(goods)} | ${first ? eur(shipping) : "see above"} | ${eur(goods + shipping)} | ${date} |`;
  });
  return [
    "| Part | Shop | Link | Price | Shipping | Total | Arrives by |",
    "|---|---|---|---|---|---|---|",
    ...rows,
  ];
}

function notFound(input: ResearchInput, run: RunState, basket: Basket): string[] {
  const found = new Set(basket.choices.map((c) => c.itemId));
  return input.items
    .filter((item) => !found.has(item.id))
    .map((item) => {
      const own = run.results.filter((r) => r.itemId === item.id);
      const offers = own.reduce((n, r) => n + r.offers.length, 0);
      const why =
        offers > 0
          ? `${offers} offer(s) read, none eligible (see rejected)`
          : own.length > 0
            ? own.map((r) => `${r.shop}: ${r.status === "ok" ? r.reason : r.status}`).join("; ")
            : (run.stoppedBy ?? "not looked at (shops blocked)");
      const optional = item.optional ? " (optional)" : "";
      return `- ${cell(item.name)}${optional}: ${cell(why)}`;
    });
}

function rejected(input: ResearchInput, run: RunState): string[] {
  return run.results.flatMap((r) => {
    const item = input.items.find((i) => i.id === r.itemId);
    if (!item) return [];
    return r.offers.flatMap((offer) => {
      const reasons = rejections(offer, item, input.latestDelivery);
      if (reasons.length === 0) return [];
      return `- ${cell(item.name)} at ${cell(r.shop)}, ${cell(offer.title)} ${link(offer.url)}: ${cell(reasons.join("; "))}`;
    });
  });
}

function unreadShops(input: ResearchInput, run: RunState): string[] {
  return input.shops.flatMap((shop) => {
    const own = run.results.filter((r) => r.shop === shop.name);
    const blocked = own.find((r) => r.status === "blocked");
    if (blocked) return `- ${cell(shop.name)}: ${cell(blocked.reason)}`;
    const failed = own.filter((r) => r.status === "failed");
    return failed.map((r) => `- ${cell(shop.name)}, ${r.itemId}: ${cell(r.reason)}`);
  });
}

const section = (title: string, lines: string[]) => [
  "",
  `## ${title}`,
  "",
  ...(lines.length > 0 ? lines : ["None."]),
];

export function renderReport(input: ResearchInput, run: RunState, today: string): string {
  const options = input.items.map((i) => choicesFor(i, run.results, input.latestDelivery));
  const basket = cheapestBasket(options);
  const required = cheapestBasket(options.filter((_, i) => !input.items[i]?.optional));
  const hasOptional = basket.choices.length > required.choices.length;
  return [
    `# Shopping research for ${cell(input.destination)}`,
    "",
    `As of ${today}; must arrive by ${input.latestDelivery}. Nothing was ordered. Check price and date before buying.`,
    ...(run.stoppedBy ? ["", `**Partial report: ${run.stoppedBy}.** Run again to resume.`] : []),
    "",
    ...table(input, basket),
    "",
    `**Grand total incl. shipping: ${eur(basket.total)}**${hasOptional ? ` (without optional parts: ${eur(required.total)})` : ""}`,
    ...(basket.choices.some((c) => input.shops.some((s) => s.name === c.shop && !s.countryIsEu))
      ? ["", "Non-EU offers: import VAT, duties and fees are not included."]
      : []),
    ...section("Not found", notFound(input, run, basket)),
    ...section("Rejected offers", rejected(input, run)),
    ...section("Shops that could not be read", unreadShops(input, run)),
    "",
    `Model cost of the last run: ${run.usd.toFixed(3)} USD.`,
    "",
  ].join("\n");
}
