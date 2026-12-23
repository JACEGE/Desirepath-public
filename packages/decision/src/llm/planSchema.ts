import { z } from "zod";

/**
 * The planner's wire format. Keys are short because output tokens are the latency of a call;
 * their meaning is explained once in the system prompt. `r` comes last so the model decides first.
 */
export const PlanAnswerSchema = z.object({
  d: z.boolean(),
  s: z.array(
    z.object({
      i: z.string().nullable(),
      k: z.enum(["click", "fill", "select", "press", "back"]),
      t: z.string(),
      v: z.string().optional(),
      x: z.string().optional(),
    }),
  ),
  r: z.string(),
});
export type PlanAnswer = z.infer<typeof PlanAnswerSchema>;
export type AnswerStep = PlanAnswer["s"][number];
