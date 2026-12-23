import type { Goal, Transition } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import { pageChanged } from "./pageChange.js";
import type { PlanLoop, PlanOutcome } from "./PlanLoop.js";
import { RunHistory } from "./RunHistory.js";
import type { LoopOutcome } from "./RunResult.js";
import type { LoopStart, StepLoop } from "./StepLoop.js";

export type PlannedLoopParts = {
  plan: Pick<PlanLoop, "run">;
  /** The cascade: only asked when the planner is stuck. It never judges "done" here. */
  cascade: Pick<StepLoop, "run">;
  maxSteps: number;
  /** Steps the cascade gets each time before the planner takes over again. */
  fallbackSteps: number;
  logger: Logger;
};

type Total = { steps: number; llmCalls: number; transitions: Transition[] };

type Turn = {
  goal: Goal;
  shared: LoopStart;
  from: LoopStart;
  planned: PlanOutcome;
  /** Steps of this attempt so far. */
  spent: number;
};

/**
 * plan -> (stuck) a few cascade steps -> plan again. The planner's verdict is the only done-check
 * (besides a caller's isDone); history, blocked steps and the trace are shared.
 */
export class PlannedLoop {
  constructor(private readonly parts: PlannedLoopParts) {}

  async run(goal: Goal, signal: AbortSignal, start: LoopStart = {}): Promise<LoopOutcome> {
    const budget = this.budget(start);
    const shared: LoopStart = {
      ...start,
      history: start.history ?? new RunHistory(),
      blocked: start.blocked ?? new Set(),
    };
    const total: Total = { steps: 0, llmCalls: 0, transitions: [] };
    let from = shared;
    let idle = false;
    for (;;) {
      const maxSteps = budget - total.steps;
      const planned = await this.parts.plan.run(goal, signal, { ...from, maxSteps });
      add(total, planned);
      // Neither the cascade's last turn nor this plan changed anything: asking again will not help.
      if (!planned.stuck || (idle && planned.steps === 0)) return { ...planned, ...total };
      const stint = await this.cascade(signal, { goal, shared, from, planned, spent: total.steps });
      add(total, stint);
      if (!stint.stuck || stint.steps === 0) return { ...stint, ...total };
      idle = !(planned.final && stint.final && pageChanged(planned.final, stint.final));
      from = { ...shared, observation: stint.final, acted: true };
    }
  }

  /** A few steps of the cascade from where the planner got stuck. */
  private cascade(signal: AbortSignal, turn: Turn): Promise<LoopOutcome> {
    const { goal, shared, from, planned, spent } = turn;
    this.parts.logger.warn("plan phase stuck, using the cascade", { why: planned.reason });
    return this.parts.cascade.run(goal, signal, {
      ...shared,
      observation: planned.final,
      trace: planned.trace,
      acted: from.acted === true || planned.steps > 0,
      maxSteps: Math.min(this.parts.fallbackSteps, this.budget(shared) - spent),
      handBack: pageChanged,
    });
  }

  private budget(start: LoopStart): number {
    return start.maxSteps ?? this.parts.maxSteps;
  }
}

function add(total: Total, part: LoopOutcome): void {
  total.steps += part.steps;
  total.llmCalls += part.llmCalls;
  total.transitions.push(...part.transitions);
}
