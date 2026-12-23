import type { LanguageModel } from "ai";
import type { PlanRequest, PlanResult, Planner } from "@desirepath/core";
import { DEFAULT_MAX_CANDIDATES, selectCandidates } from "../selection/selectCandidates.js";
import { PLAN_SYSTEM, planUserText } from "./planPrompt.js";
import { PlanAnswerSchema } from "./planSchema.js";
import { askStructured, NO_THINKING } from "./structured.js";
import { validatePlan } from "./validatePlan.js";

export type LlmPlannerOptions = {
  model: LanguageModel;
  /** Candidates shown to the model (default {@link DEFAULT_MAX_CANDIDATES}). */
  maxCandidates?: number;
};

/** Plans every foreseeable step with one model call, without thinking unless asked to be careful. */
export class LlmPlanner implements Planner {
  constructor(private readonly options: LlmPlannerOptions) {}

  async plan(req: PlanRequest, signal: AbortSignal): Promise<PlanResult> {
    const { shown, omitted } = selectCandidates({
      goal: req.task,
      history: req.history,
      candidates: req.candidates,
      limit: this.options.maxCandidates ?? DEFAULT_MAX_CANDIDATES,
    });
    const answer = await askStructured({
      model: this.options.model,
      schema: PlanAnswerSchema,
      system: PLAN_SYSTEM,
      content: planUserText({ req, shown, omitted }),
      signal,
      ...(req.careful ? {} : { providerOptions: NO_THINKING }),
    });
    return validatePlan(answer, shown, req.variableNames);
  }
}
