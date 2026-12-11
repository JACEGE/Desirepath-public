import { z } from "zod";
import { StateFingerprintSchema } from "./state.js";
import { TransitionSchema } from "./transition.js";

export const RouteSchema = z.object({
  from: StateFingerprintSchema,
  to: StateFingerprintSchema,
  steps: z.array(TransitionSchema),
  expectedCostMs: z.number().nonnegative(),
});
export type Route = z.infer<typeof RouteSchema>;
