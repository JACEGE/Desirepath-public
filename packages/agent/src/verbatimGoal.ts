import type { Goal } from "@desirepath/core";

/**
 * The user's words as written, for model requests typed as `Goal`. core's brand implies
 * normalisation (the graph key); a model needs the case and punctuation ("Ada Lovelace").
 */
export function verbatimGoal(text: string): Goal {
  return text as Goal;
}
