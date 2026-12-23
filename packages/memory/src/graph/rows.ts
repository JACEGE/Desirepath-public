import { type Transition, TransitionSchema, ActionSchema } from "@desirepath/core";
import { z } from "zod";

export const TransitionRowSchema = z.object({
  key: z.string(),
  from_version: z.union([z.literal(1), z.literal(2)]),
  origin: z.string(),
  from_hash: z.string(),
  to_origin: z.string(),
  to_hash: z.string(),
  goal: z.string(),
  action_json: z.string(),
  side_effect: z.number().int(),
  requires: z.number().int(),
  median_duration_ms: z.number(),
  success_rate: z.number(),
  durations_json: z.string(),
  hits: z.number().int(),
  failures: z.number().int(),
  last_seen: z.string(),
  decided_by: z.string(),
});
export type TransitionRow = z.infer<typeof TransitionRowSchema>;

const jsonStrings = z.string().transform((s) => z.array(z.string()).parse(JSON.parse(s)));

export const GoalRouteRowSchema = z.object({
  goal: z.string(),
  origin: z.string(),
  state_hash: z.string(),
  steps_json: jsonStrings,
  free: z.number().int(),
  evidence_json: jsonStrings,
});

const DurationsSchema = z.array(z.number());

export function toRow(key: string, t: Transition, durations: readonly number[]): TransitionRow {
  return {
    key,
    from_version: t.from.version,
    origin: t.from.origin,
    from_hash: t.from.hash,
    to_origin: t.to.origin,
    to_hash: t.to.hash,
    goal: t.goal,
    action_json: JSON.stringify(t.action),
    side_effect: t.sideEffect ? 1 : 0,
    requires: t.requires ? 1 : 0,
    median_duration_ms: t.cost.medianDurationMs,
    success_rate: t.cost.successRate,
    durations_json: JSON.stringify(durations),
    hits: t.stats.hits,
    failures: t.stats.failures,
    last_seen: t.stats.lastSeen,
    decided_by: t.decidedBy,
  };
}

/** Parses an untrusted DB row; throws ZodError if the stored data is malformed. */
export function fromRow(raw: unknown): { transition: Transition; durations: number[] } {
  const r = TransitionRowSchema.parse(raw);
  const transition = TransitionSchema.parse({
    from: { version: r.from_version, origin: r.origin, hash: r.from_hash },
    goal: r.goal,
    action: ActionSchema.parse(JSON.parse(r.action_json)),
    to: { version: r.from_version, origin: r.to_origin, hash: r.to_hash },
    sideEffect: r.side_effect === 1,
    requires: r.requires === 1,
    cost: { medianDurationMs: r.median_duration_ms, successRate: r.success_rate },
    stats: { hits: r.hits, failures: r.failures, lastSeen: r.last_seen },
    decidedBy: r.decided_by,
  });
  return { transition, durations: DurationsSchema.parse(JSON.parse(r.durations_json)) };
}
