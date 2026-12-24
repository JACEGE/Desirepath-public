import { z } from "zod";
import { CandidateSchema } from "./candidate.js";
import { StateFingerprintSchema } from "./state.js";

export const DecidedBySchema = z.enum(["graph", "ranker", "llm", "vision"]);
export type DecidedBy = z.infer<typeof DecidedBySchema>;

/** Normalized goal text: trimmed, lower-cased, whitespace collapsed. */
export function normalizeGoalText(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

export const GoalSchema = z
  .string()
  .transform(normalizeGoalText)
  .pipe(z.string().min(1))
  .brand<"Goal">();
export type Goal = z.infer<typeof GoalSchema>;

export function toGoal(text: string): Goal {
  return GoalSchema.parse(text);
}

/** Training data for the ranker: every LLM/ranker decision is stored. */
export const DecisionRecordSchema = z.object({
  state: StateFingerprintSchema,
  goal: z.string().min(1),
  candidates: z.array(CandidateSchema.omit({ row: true, rowHash: true })),
  chosenId: z.string().min(1),
  decidedBy: z.enum(["llm", "ranker"]),
  confidence: z.number().min(0).max(1),
});
export type DecisionRecord = z.infer<typeof DecisionRecordSchema>;
