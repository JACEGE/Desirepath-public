import type { Goal, HistoryEntry, PlanResult, Planner } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import type { DatasetRecorder } from "./DatasetRecorder.js";
import type { DenialLog } from "./DenialLog.js";
import type { GoalChecker } from "./GoalChecker.js";
import { LoopGuard } from "./LoopGuard.js";
import { PlanAhead, type Planned } from "./PlanAhead.js";
import { planRequest } from "./planRequest.js";
import type { ElementStep } from "./PlanStepLocator.js";
import type { PlanStepRunner } from "./PlanStepRunner.js";
import { planCandidates } from "./planTarget.js";
import type { LoopOutcome } from "./RunResult.js";
import type { Observation, StateObserver } from "./StateObserver.js";
import type { LoopStart } from "./StepLoop.js";
import type { TraceRecorder } from "./TraceRecorder.js";

/** Plans in a row that changed nothing before the plan phase gives up. */
const MAX_FRUITLESS_PLANS = 2;

export type PlanLoopParts = {
  planner: Planner;
  runner: Pick<PlanStepRunner, "run">;
  observer: Pick<StateObserver, "observe" | "hasBlindSpots">;
  /** Asks the caller's isDone only: without one the planner gives the verdict. */
  checker: GoalChecker;
  hasIsDone: boolean;
  trace: TraceRecorder;
  dataset: DatasetRecorder;
  denials: DenialLog;
  variables: Readonly<Record<string, string>>;
  /** The goal as the user wrote it. */
  task: string;
  maxSteps: number;
  logger: Logger;
};

/** A plan phase's result; `trace` lets the cascade continue the same run. */
export type PlanOutcome = LoopOutcome & { trace: TraceRecorder };

type PlanRun = {
  goal: Goal;
  observation: Observation;
  guard: LoopGuard;
  /** Replay acted before this phase. */
  actedBefore: boolean;
  maxSteps: number;
  steps: number;
  llmCalls: number;
  /** The last plan led nowhere: the planner should think longer about the next one. */
  careful: boolean;
  /** Asked for while a step's element is still being looked for. */
  ahead: PlanAhead;
};

type End = { success: boolean; stuck: boolean; reason: string };

const REACHED: End = { success: true, stuck: false, reason: "goal reached" };
const OUT_OF_STEPS: End = { success: false, stuck: false, reason: "max steps reached" };
const DENIED: End = { success: false, stuck: false, reason: "irreversible action denied" };
const stuck = (reason: string): End => ({ success: false, stuck: true, reason });

/**
 * plan -> (ground -> act)* -> plan again, until done, stuck or out of steps. May run several times
 * in one attempt: history and blocked steps come with the start.
 */
export class PlanLoop {
  constructor(private readonly parts: PlanLoopParts) {}

  async run(goal: Goal, signal: AbortSignal, start: LoopStart = {}): Promise<PlanOutcome> {
    const earlier = this.parts.trace.transitions.length;
    const run: PlanRun = {
      goal,
      observation: start.observation ?? (await this.parts.observer.observe(signal)),
      guard: new LoopGuard(start.blocked, start.avoid, this.parts.denials, start.history),
      actedBefore: start.acted === true,
      maxSteps: start.maxSteps ?? this.parts.maxSteps,
      steps: 0,
      llmCalls: 0,
      careful: false,
      ahead: new PlanAhead(),
    };
    await this.parts.dataset.capture(0);
    const end = await this.drive(run, signal).finally(() => run.ahead.drop());
    await this.parts.trace.finish(end.success);
    return {
      ...end,
      steps: run.steps,
      llmCalls: run.llmCalls,
      transitions: this.parts.trace.transitions.slice(earlier),
      final: run.observation,
      trace: this.parts.trace,
    };
  }

  private async drive(run: PlanRun, signal: AbortSignal): Promise<End> {
    if (await this.isDone(run, signal)) return REACHED;
    let fruitless = 0;
    for (;;) {
      const ahead = run.ahead.take(run.observation);
      const plan = await (ahead ?? this.plan(run, signal));
      if (typeof plan === "string") return stuck(plan);
      const verdict = this.verdict(run, plan);
      if (verdict) return verdict;
      if (plan.steps.length === 0) {
        run.careful = true;
        run.observation = await this.parts.observer.observe(signal);
        continue;
      }
      const followed = await this.follow(run, plan, signal);
      if (followed.end) return followed.end;
      if (this.parts.hasIsDone && run.steps >= run.maxSteps) return OUT_OF_STEPS;
      fruitless = followed.progress ? 0 : fruitless + 1;
      run.careful = fruitless > 0;
      if (fruitless >= MAX_FRUITLESS_PLANS) {
        return stuck(`no progress with ${MAX_FRUITLESS_PLANS} plans in a row`);
      }
    }
  }

  /** Whether this plan already ends the phase. An empty one does only after a careful attempt. */
  private verdict(run: PlanRun, plan: PlanResult): End | undefined {
    if (plan.done && !this.parts.hasIsDone) {
      const acted = run.actedBefore || run.steps > 0;
      return acted ? REACHED : stuck("the planner calls the goal done before any step");
    }
    if (run.steps >= run.maxSteps) return OUT_OF_STEPS;
    if (!plan.done && plan.steps.length === 0 && run.careful) {
      return stuck(`the planner sees no way forward: ${plan.reason}`);
    }
    return undefined;
  }

  /** `missing` = a step that is about to be given up, not in the history yet. */
  private async plan(run: PlanRun, signal: AbortSignal, missing?: ElementStep): Promise<Planned> {
    const request = {
      careful: run.careful,
      unlisted: await this.parts.observer.hasBlindSpots(run.observation),
      ...planRequest({
        task: this.parts.task,
        observation: run.observation,
        candidates: planCandidates(run.observation, this.parts.denials),
        variables: this.parts.variables,
        history: [...run.guard.history.recent(), ...(missing ? [missingEntry(missing)] : [])],
      }),
    };
    run.llmCalls += 1;
    try {
      return await this.parts.planner.plan(request, signal);
    } catch (error) {
      if (signal.aborted) throw error;
      this.parts.logger.warn("planning failed", { error: String(error) });
      return `planning failed: ${String(error)}`;
    }
  }

  /** Runs the plan's steps until it is used up or the page no longer fits it. */
  private async follow(
    run: PlanRun,
    plan: PlanResult,
    signal: AbortSignal,
  ): Promise<{ progress: boolean; end?: End }> {
    const planned = run.observation;
    let progress = false;
    for (const step of plan.steps) {
      if (run.steps >= run.maxSteps) break;
      const { goal, observation: current, guard } = run;
      const acted = run.actedBefore || run.steps > 0;
      const onMissing = (observation: Observation, missing: ElementStep): void => {
        const then = { ...run, observation, careful: !progress };
        run.llmCalls += 1;
        run.ahead.start(observation, signal, (s) => this.plan(then, s, missing));
      };
      const args = { goal, step, planned, current, guard, acted, stepNo: run.steps + 1, onMissing };
      const result = await this.parts.runner.run(args, signal);
      if (result.kind === "denied") return { progress, end: DENIED };
      if (result.kind === "replan") {
        this.parts.logger.warn("leaving the plan", { why: result.why });
        run.observation = result.observation ?? run.observation;
        break;
      }
      run.steps += 1;
      run.observation = result.observation;
      progress ||= result.progress;
      if (await this.isDone(run, signal)) return { progress, end: REACHED };
      if (!result.follow) break;
    }
    return { progress };
  }

  private async isDone(run: PlanRun, signal: AbortSignal): Promise<boolean> {
    const args = { goal: this.parts.task, observation: run.observation, acted: true };
    return (await this.parts.checker.check(args, signal)).done;
  }
}

function missingEntry(step: ElementStep): HistoryEntry {
  return { kind: step.kind, role: "element", name: step.target, outcome: "failed" };
}
