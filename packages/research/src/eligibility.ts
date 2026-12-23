import type { IsoDate } from "./holidays.js";
import type { Item } from "./input.js";
import type { Offer } from "./offer.js";

/** An offer that may be bought: everything the basket needs is known. */
export type EligibleOffer = Offer & {
  unitPriceEur: number;
  shippingEur: number;
  latestDate: IsoDate;
};

function versionProblems(offer: Offer, item: Item): string[] {
  const facts = item.mustHave.length > 0 ? item.mustHave : [item.name];
  return facts.flatMap((fact, i) => {
    const answer = offer.matches[i] ?? "unsure";
    if (answer === "yes") return [];
    return [answer === "no" ? `wrong version: ${fact}` : `not confirmed: ${fact}`];
  });
}

function stockProblem(offer: Offer, quantity: number): string | undefined {
  if (offer.stock === "out_of_stock") return "out of stock";
  if (offer.stock === "unknown") return "stock not stated";
  if (offer.available !== null && offer.available < quantity) {
    return `only ${offer.available} of ${quantity} in stock`;
  }
  return undefined;
}

function dateProblem(offer: Offer, latest: IsoDate): string | undefined {
  if (offer.latestDate === null) {
    return offer.dispatchOnly ? "no date: only a dispatch time" : "no delivery date";
  }
  return offer.latestDate > latest ? `too late: ${offer.latestDate}` : undefined;
}

/** Why an offer may not be bought; empty = eligible. */
export function rejections(offer: Offer, item: Item, latest: IsoDate): string[] {
  return [
    ...versionProblems(offer, item),
    stockProblem(offer, item.quantity),
    dateProblem(offer, latest),
    offer.unitPriceEur === null ? "price unknown" : undefined,
    offer.shippingEur === null ? "shipping unknown" : undefined,
  ].filter((reason) => reason !== undefined);
}

export function isEligible(offer: Offer, item: Item, latest: IsoDate): offer is EligibleOffer {
  return rejections(offer, item, latest).length === 0;
}
