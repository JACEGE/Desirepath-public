import { z } from "zod";

/** Max entries in one choice question's criteria (API limit). */
export const MAX_CRITERIA = 255;

export type JevChoiceQuestion = {
  type: "choice";
  instructions: string;
  criteria: Record<string, string | null>;
};

export type JevRequest = {
  model: string;
  state: string | Record<string, unknown> | unknown[];
  questions: Record<string, JevChoiceQuestion>;
};

export const JevChoiceAnswerSchema = z.object({
  type: z.literal("choice"),
  choice: z.string(),
  confidence: z.number().min(0).max(1),
  probabilities: z.record(z.string(), z.number().min(0).max(1)),
});
export type JevChoiceAnswer = z.infer<typeof JevChoiceAnswerSchema>;

export const JevResponseSchema = z.object({
  model: z.string(),
  answers: z.record(z.string(), JevChoiceAnswerSchema),
  usage: z.object({ input_tokens: z.number(), output_tokens: z.number() }),
});
export type JevResponse = z.infer<typeof JevResponseSchema>;

/** 400 -> {detail: string|object}; 422 -> {detail: [{loc,msg,type}]}. Unknown bodies are tolerated. */
export const JevErrorBodySchema = z.object({ detail: z.unknown() });
