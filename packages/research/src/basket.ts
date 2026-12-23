import type { EligibleOffer } from "./eligibility.js";

export type Choice = { itemId: string; shop: string; quantity: number; offer: EligibleOffer };

export type Basket = {
  choices: Choice[];
  /** Shipping once per shop (0 where the free-shipping threshold is reached). */
  shippingByShop: Map<string, number>;
  total: number;
};

const cents = (eur: number) => Math.round(eur * 100);
const lineCents = (c: Choice) => cents(c.offer.unitPriceEur) * c.quantity;

/** Per shop: the highest shipping fee and free-shipping threshold among the chosen offers. */
function shippingCents(choices: readonly Choice[]): Map<string, number> {
  const byShop = new Map<string, Choice[]>();
  for (const c of choices) byShop.set(c.shop, [...(byShop.get(c.shop) ?? []), c]);
  return new Map(
    [...byShop].map(([shop, own]) => {
      const goods = own.reduce((sum, c) => sum + lineCents(c), 0);
      const thresholds = own.flatMap((c) => c.offer.freeShippingFromEur ?? []);
      const free = thresholds.length > 0 && goods >= cents(Math.max(...thresholds));
      return [shop, free ? 0 : Math.max(...own.map((c) => cents(c.offer.shippingEur)))];
    }),
  );
}

/**
 * Cheapest way to get one choice per item. Exact branch and bound: shipping is never negative, so
 * the goods alone are a lower bound.
 */
export function cheapestBasket(optionsPerItem: readonly (readonly Choice[])[]): Basket {
  const items = optionsPerItem
    .filter((options) => options.length > 0)
    .map((options) => [...options].sort((a, b) => lineCents(a) - lineCents(b)));
  const rest = items.map((_, i) =>
    items.slice(i).reduce((sum, options) => sum + Math.min(...options.map(lineCents)), 0),
  );
  let best: { choices: Choice[]; cost: number } = { choices: [], cost: Infinity };
  const picked: Choice[] = [];
  const search = (index: number, goods: number): void => {
    if (goods + (rest[index] ?? 0) >= best.cost) return;
    const options = items[index];
    if (!options) {
      const cost = [...shippingCents(picked).values()].reduce((sum, c) => sum + c, goods);
      if (cost < best.cost) best = { choices: [...picked], cost };
      return;
    }
    for (const choice of options) {
      picked.push(choice);
      search(index + 1, goods + lineCents(choice));
      picked.pop();
    }
  };
  search(0, 0);
  const shipping = shippingCents(best.choices);
  return {
    choices: best.choices,
    shippingByShop: new Map([...shipping].map(([shop, c]) => [shop, c / 100])),
    total: best.cost / 100,
  };
}
