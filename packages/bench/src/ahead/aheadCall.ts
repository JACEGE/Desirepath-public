import { z } from "zod";

export const WAYS = ["link", "other", "known", "script", "same"] as const;

export const AheadCallSchema = z.object({
  way: z.enum(WAYS),
  asks: z.enum(["steps", "verdict"]),
  seenMs: z.number(),
  toldMs: z.number(),
  askedMs: z.number(),
  planMs: z.number(),
  html: z
    .object({
      fetchMs: z.number(),
      needed: z.number(),
      held: z.number(),
      hasFirst: z.boolean(),
      wordsShown: z.number(),
    })
    .optional(),
});
export type AheadCall = z.infer<typeof AheadCallSchema>;
export type PlainHtml = NonNullable<AheadCall["html"]>;
