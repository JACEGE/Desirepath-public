import { generateText, type LanguageModel, type SystemModelMessage } from "ai";
import type { AskedAhead, Candidate, PlanRequest, PlanResult, Planner } from "@desirepath/core";
import { DEFAULT_MAX_CANDIDATES, selectCandidates } from "../selection/selectCandidates.js";
import { planSystem, planUserText } from "./planPrompt.js";
import { parsePlanLines } from "./planLines.js";
import { NO_THINKING } from "./structured.js";
import { validatePlan } from "./validatePlan.js";

export type LlmPlannerOptions = {
  model: LanguageModel;
  /** Candidates shown to the model (default {@link DEFAULT_MAX_CANDIDATES}). */
  maxCandidates?: number;
};

/** Sent again within five minutes, it costs a tenth. */
const cached = (content: string): SystemModelMessage => ({
  role: "system",
  content,
  providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
});

/** What the model reads, and the elements its numbers stand for. */
type Question = { system: string; text: string; careful: boolean; shown: readonly Candidate[] };

const readsSame = (a: Question, b: Question): boolean =>
  a.system === b.system && a.text === b.text && a.careful === b.careful;

/** Plans every foreseeable step with one model call, without thinking unless asked to be careful. */
export class LlmPlanner implements Planner {
  constructor(private readonly options: LlmPlannerOptions) {}

  async plan(req: PlanRequest, signal: AbortSignal): Promise<PlanResult> {
    const question = this.question(req);
    return planOf(await this.ask(question, signal), question);
  }

  ahead(req: PlanRequest, signal: AbortSignal): AskedAhead {
    const question = this.question(req);
    const answer = this.ask(question, signal);
    answer.catch(() => undefined);
    return (later) => {
      const now = this.question(later);
      return readsSame(question, now) ? answer.then((text) => planOf(text, now)) : undefined;
    };
  }

  private question(req: PlanRequest): Question {
    const { shown, omitted } = selectCandidates({
      goal: req.task,
      history: req.history,
      candidates: req.candidates,
      limit: this.options.maxCandidates ?? DEFAULT_MAX_CANDIDATES,
    });
    const text = planUserText({ req, shown, omitted });
    return { system: planSystem(req), text, careful: req.careful === true, shown };
  }

  private async ask({ system, text, careful }: Question, signal: AbortSignal): Promise<string> {
    const answer = await generateText({
      model: this.options.model,
      system: cached(system),
      messages: [{ role: "user", content: text }],
      abortSignal: signal,
      ...(careful ? {} : { providerOptions: NO_THINKING }),
    });
    return answer.text;
  }
}

const planOf = (answer: string, { shown }: Question): PlanResult =>
  validatePlan(parsePlanLines(answer), shown);
