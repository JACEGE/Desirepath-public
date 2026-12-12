import { z } from "zod";

/** Default model for decisions, text filling and the goal judge. */
export const DEFAULT_MODEL_ID = "claude-haiku-5-5";

const modelId = z.string().min(1).default(DEFAULT_MODEL_ID);

export const ModelConfigSchema = z.object({
  /** Rung 3 decision model. */
  decision: modelId,
  /** Fills fields no configured variable matches. */
  textFill: modelId,
  /** "Is the goal reached?" check. */
  goalJudge: modelId,
  /** Rung 4: multimodal model that picks a mark on the set-of-marks screenshot. */
  vision: modelId,
});
export type ModelConfig = z.output<typeof ModelConfigSchema>;
export type ModelConfigInput = z.input<typeof ModelConfigSchema>;

/**
 * Model ids from explicit input, then env (DESIREPATH_MODEL for all three, or
 * DESIREPATH_MODEL_DECISION / _TEXT_FILL / _GOAL_JUDGE / _VISION per role), then the Haiku default.
 */
export function resolveModelConfig(
  env: Readonly<Record<string, string | undefined>>,
  input: ModelConfigInput = {},
): ModelConfig {
  const all = env["DESIREPATH_MODEL"];
  return ModelConfigSchema.parse({
    decision: input.decision ?? env["DESIREPATH_MODEL_DECISION"] ?? all,
    textFill: input.textFill ?? env["DESIREPATH_MODEL_TEXT_FILL"] ?? all,
    goalJudge: input.goalJudge ?? env["DESIREPATH_MODEL_GOAL_JUDGE"] ?? all,
    vision: input.vision ?? env["DESIREPATH_MODEL_VISION"] ?? all,
  });
}
