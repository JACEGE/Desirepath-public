import { readFile } from "node:fs/promises";
import { z } from "zod";

const isoDate = z.iso.date();

const ItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  quantity: z.number().int().positive().default(1),
  /** Facts an offer must verifiably have, e.g. "exactly the HS version". */
  mustHave: z.array(z.string().min(1)).default([]),
  /** Other products that are just as good. */
  alternatives: z.array(z.string().min(1)).default([]),
  optional: z.boolean().default(false),
});

const ShopSchema = z.object({
  name: z.string().min(1),
  startUrl: z.url({ protocol: /^https?$/ }),
  countryIsEu: z.boolean(),
});

const unique = (values: readonly string[]) => new Set(values).size === values.length;

export const InputSchema = z.object({
  items: z
    .array(ItemSchema)
    .min(1)
    .refine((items) => unique(items.map((i) => i.id)), "item ids must be unique"),
  shops: z
    .array(ShopSchema)
    .min(1)
    .refine((shops) => unique(shops.map((s) => s.name)), "shop names must be unique"),
  destination: z.string().min(1),
  latestDelivery: isoDate,
  limits: z.object({
    maxOffersPerItemAndShop: z.number().int().positive(),
    maxMinutes: z.number().positive(),
    maxUsd: z.number().positive(),
  }),
});

export type ResearchInput = z.output<typeof InputSchema>;
export type Item = ResearchInput["items"][number];
export type Shop = ResearchInput["shops"][number];

export async function loadInput(path: string): Promise<ResearchInput> {
  return InputSchema.parse(JSON.parse(await readFile(path, "utf8")));
}
