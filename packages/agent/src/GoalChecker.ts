import type { Page } from "playwright";
import type { GoalJudge, Logger } from "@desirepath/decision";
import type { Observation } from "./StateObserver.js";

export type IsDone = (page: Page) => Promise<boolean>;

/**
 * Decides "goal reached". A caller predicate wins; otherwise the LLM judge is asked, but only
 * after at least one action ran (the start state is never "done" by LLM opinion).
 */
export class GoalChecker {
  constructor(
    private readonly options: { isDone?: IsDone; judge?: GoalJudge; page: Page; logger: Logger },
  ) {}

  /** `llmCalls` is 1 when the judge was consulted. Errors count as "not done" and are logged. */
  async check(
    args: { goal: string; observation: Observation; acted: boolean },
    signal: AbortSignal,
  ): Promise<{ done: boolean; llmCalls: number }> {
    const { isDone, judge, page, logger } = this.options;
    try {
      if (isDone) return { done: await isDone(page), llmCalls: 0 };
      if (!judge || !args.acted) return { done: false, llmCalls: 0 };
      const verdict = await judge.judge(
        { goal: args.goal, candidates: args.observation.candidates },
        signal,
      );
      return { done: verdict.done, llmCalls: 1 };
    } catch (error) {
      if (signal.aborted) throw error;
      logger.warn("goal check failed", { error: String(error) });
      return { done: false, llmCalls: judge && !isDone ? 1 : 0 };
    }
  }
}
