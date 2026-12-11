import { z } from "zod";

/** What the LLM must answer when picking a candidate. */
export const LlmChoiceSchema = z.object({
  candidateId: z.string().nullable().describe("id of the chosen candidate, or null if none fits"),
  confidence: z.number().min(0).max(1).describe("0..1 how sure you are"),
  reason: z.string().describe("one short sentence"),
});
export type LlmChoice = z.infer<typeof LlmChoiceSchema>;

export const LlmDoneSchema = z.object({
  done: z.boolean(),
  reason: z.string(),
});
export type LlmDone = z.infer<typeof LlmDoneSchema>;

/** Which known variable (by NAME, never value) a form field should receive, or free text. */
export const LlmFillSchema = z.object({
  variable: z.string().nullable().describe("name of the matching variable, or null"),
  value: z.string().nullable().describe("literal text to type when no variable matches"),
});
export type LlmFill = z.infer<typeof LlmFillSchema>;
