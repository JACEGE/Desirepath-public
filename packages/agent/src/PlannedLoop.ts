import type { Goal, Transition } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import { pageChanged } from "./pageChange.js";
import type { PlanLoop } from "./PlanLoop.js";
import type { PlanOutcome } from "./PlanRun.js";
import { RunHistory } from "./RunHistory.js";
import type { LoopOutcome } from "./RunResult.js";
import type { ScriptOutcome, ScriptTurn } from "./script/ScriptTurn.js";
import type { LoopStart, StepLoop } from "./StepLoop.js";

export type PlannedLoopParts = {
  plan: Pick<PlanLoop, "run">;
  /** The cascade: only asked when the planner is stuck. It never judges "done" here. */
  cascade: Pick<StepLoop, "run">;
  /** Tried first on a step that does not work. */
  script?: Pick<ScriptTurn, "run" | "canTry"> | undefined;
  maxSteps: number;
  /** Steps the cascade gets each time before the planner takes over again. */
  fallbackSteps: number;
  logger: Logger;
};

type Total = { steps: number; llmCalls: number; transitions: Transition[] };

type Turn = {
  goal: Goal;
  shared: LoopStart & { history: RunHistory };
  from: LoopStart;
  planned: PlanOutcome;
};

type Next = { end: LoopOutcome } | { from: LoopStart; idle: boolean };

/**
 * plan -> (stuck on a step) a script for it -> (no help) a few cascade steps -> plan again. The planner's verdict is the only done-check
 * (besides a caller's isDone); history, blocked steps and the trace are shared.
 */
export class PlannedLoop {
  constructor(private readonly parts: PlannedLoopParts) {}

  async run(goal: Goal, signal: AbortSignal, start: LoopStart = {}): Promise<LoopOutcome> {
    const budget = this.budget(start);
    const shared = {
      ...start,
      history: start.history ?? new RunHistory(),
      blocked: start.blocked ?? new Set(),
    };
    const total: Total = { steps: 0, llmCalls: 0, transitions: [] };
    let from: LoopStart = shared;
    let idle = false;
    for (;;) {
      const maxSteps = budget - total.steps;
      const planned = await this.parts.plan.run(goal, signal, { ...from, maxSteps });
      add(total, planned);
      // Neither the cascade's last turn nor this plan changed anything: asking again will not help.
      if (!planned.stuck || (idle && planned.steps === 0)) return { ...planned, ...total };
      const next = await this.unstick(signal, { goal, shared, from, planned }, total);
      if ("end" in next) return next.end;
      ({ from, idle } = next);
    }
  }

  /** A script for the stuck step, else the cascade; then the planner goes on from there. */
  private async unstick(signal: AbortSignal, turn: Turn, total: Total): Promise<Next> {
    const { planned, shared } = turn;
    const script = await this.script(signal, turn, total.steps);
    if (script) add(total, script);
    if (script && !script.stuck) return { end: { ...script, ...total } };
    if (script?.helped) {
      return { from: { ...shared, observation: script.final, acted: true }, idle: false };
    }
    const observation = script?.final ?? planned.final;
    const at = { ...turn, planned: { ...planned, final: observation } };
    const stint = await this.cascade(signal, at, total.steps);
    add(total, stint);
    if (!stint.stuck || stint.steps === 0) return { end: { ...stint, ...total } };
    const idle = !(stint.final && pageChanged(observation, stint.final));
    return { from: { ...shared, observation: stint.final, acted: true }, idle };
  }

  /** A script for the step the planner got stuck on, if that is what stopped it. */
  private async script(
    signal: AbortSignal,
    turn: Turn,
    spent: number,
  ): Promise<ScriptOutcome | undefined> {
    const { planned, shared, goal } = turn;
    const { final: observation, trouble, trace } = planned;
    const maxSteps = this.budget(shared) - spent;
    const { script, logger } = this.parts;
    if (!script || trouble === undefined || maxSteps <= 0) return undefined;
    if (!script.canTry(observation)) return undefined;
    logger.warn("plan phase stuck, asking for a script", { why: planned.reason });
    const { history } = shared;
    return script.run(
      { goal, trouble, observation, history, trace, taken: spent, maxSteps },
      signal,
    );
  }

  /** A few steps of the cascade from where the planner got stuck. */
  private cascade(signal: AbortSignal, turn: Turn, spent: number): Promise<LoopOutcome> {
    const { goal, shared, from, planned } = turn;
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
