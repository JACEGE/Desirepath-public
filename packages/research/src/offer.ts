import { z } from "zod";

export const AnswerSchema = z.enum(["yes", "no", "unsure"]);

/** What one page verifiably says about one item; unknown is null, never guessed. */
export const OfferSchema = z.object({
  url: z.string(),
  title: z.string(),
  /** One answer per must-have fact, in the item's order. */
  matches: z.array(AnswerSchema),
  unitPriceEur: z.number().nullable(),
  shippingEur: z.number().nullable(),
  freeShippingFromEur: z.number().nullable(),
  stock: z.enum(["in_stock", "out_of_stock", "unknown"]),
  /** Units the shop says it has; null = not stated. */
  available: z.number().nullable(),
  /** As written on the page. */
  deliveryText: z.string().nullable(),
  dispatchOnly: z.boolean(),
  latestDate: z.iso.date().nullable(),
  /** Shipping or delivery values may come from the shop's general shipping page. */
  usedShippingPage: z.boolean(),
});

export type Offer = z.infer<typeof OfferSchema>;
