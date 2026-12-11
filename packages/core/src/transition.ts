import { z } from "zod";
import { type Action, ActionSchema, actionKey } from "./action.js";
import { DecidedBySchema } from "./decision.js";
import { type StateFingerprint, StateFingerprintSchema } from "./state.js";

export const TransitionSchema = z.object({
  from: StateFingerprintSchema,
  goal: z.string().min(1),
  action: ActionSchema,
  to: StateFingerprintSchema,
  sideEffect: z.boolean(),
  requires: z.boolean(),
  cost: z.object({
    medianDurationMs: z.number().nonnegative(),
    successRate: z.number().min(0).max(1),
  }),
  stats: z.object({
    hits: z.number().int().nonnegative(),
    failures: z.number().int().nonnegative(),
    lastSeen: z.string(),
  }),
  decidedBy: DecidedBySchema,
});
export type Transition = z.infer<typeof TransitionSchema>;

/** Identity of an edge: origin + from-hash + action key. Opaque string. */
export type TransitionKey = string & { readonly __brand: "TransitionKey" };

export function makeTransitionKey(from: StateFingerprint, action: Action): TransitionKey {
  return JSON.stringify([from.version, from.origin, from.hash, actionKey(action)]) as TransitionKey;
}

export function transitionKey(t: Pick<Transition, "from" | "action">): TransitionKey {
  return makeTransitionKey(t.from, t.action);
}
