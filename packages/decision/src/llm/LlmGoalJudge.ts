import type { LanguageModel } from "ai";
import type { Candidate } from "@desirepath/core";
import { DONE_SYSTEM, doneUserText } from "./prompts.js";
import { LlmDoneSchema } from "./schemas.js";
import { askStructured, NO_THINKING } from "./structured.js";

export type GoalVerdict = { done: boolean; reason: string };

/** The "done" decision kind: is the goal achieved given what is on the page now? */
export interface GoalJudge {
  judge(
    req: { goal: string; candidates: readonly Candidate[] },
    signal: AbortSignal,
  ): Promise<GoalVerdict>;
}

export class LlmGoalJudge implements GoalJudge {
  constructor(private readonly options: { model: LanguageModel }) {}

  async judge(
    req: { goal: string; candidates: readonly Candidate[] },
    signal: AbortSignal,
  ): Promise<GoalVerdict> {
    return askStructured({
      model: this.options.model,
      schema: LlmDoneSchema,
      system: DONE_SYSTEM,
      content: doneUserText(req),
      signal,
      providerOptions: NO_THINKING,
    });
  }
}
