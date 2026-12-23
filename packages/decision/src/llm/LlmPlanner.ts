import { generateText, type LanguageModel } from "ai";
import type { PlanRequest, PlanResult, Planner } from "@desirepath/core";
import { DEFAULT_MAX_CANDIDATES, selectCandidates } from "../selection/selectCandidates.js";
import { PLAN_SYSTEM, planUserText } from "./planPrompt.js";
import { parsePlanLines } from "./planLines.js";
import { NO_THINKING } from "./structured.js";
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
    const answer = await generateText({
      model: this.options.model,
      system: PLAN_SYSTEM,
      messages: [{ role: "user", content: planUserText({ req, shown, omitted }) }],
      abortSignal: signal,
      ...(req.careful ? {} : { providerOptions: NO_THINKING }),
    });
    return validatePlan(parsePlanLines(answer.text), shown, req.variableNames);
  }
}
