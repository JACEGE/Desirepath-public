import type { Item } from "./input.js";
import type { Offer } from "./offer.js";

export const item: Item = {
  id: "widget",
  name: "Widget HS",
  quantity: 1,
  mustHave: ["the HS version"],
  alternatives: [],
  optional: false,
};

export const offer = (extra: Partial<Offer> = {}): Offer => ({
  url: "http://shop/p",
  title: "Widget HS",
  matches: ["yes"],
  unitPriceEur: 12.5,
  shippingEur: 4.9,
  freeShippingFromEur: null,
  stock: "in_stock",
  available: null,
  deliveryText: "1-3 Werktage",
  dispatchOnly: false,
  latestDate: "2026-12-30",
  usedShippingPage: false,
  ...extra,
});

/** What the extraction model would answer for a page stating 12,50 € / 4,90 € / 1-3 Werktage. */
export const modelAnswer = (extra: Record<string, unknown> = {}) => ({
  isProductPage: true,
  title: "Widget HS",
  matches: [{ fact: 1, answer: "yes" }],
  unitPriceEur: 12.5,
  priceQuote: "12,50 €",
  shippingEur: 4.9,
  shippingQuote: "Versand 4,90 €",
  freeShippingFromEur: null,
  freeShippingQuote: null,
  stock: "in_stock",
  available: null,
  stockQuote: "Auf Lager",
  deliveryText: "Lieferzeit 1-3 Werktage",
  deliveryKind: "delivery",
  earliestDate: null,
  latestDate: null,
  ...extra,
});
