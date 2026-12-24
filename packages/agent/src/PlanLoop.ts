import type { Goal, HistoryEntry, PlanRequest, PlanResult, Planner } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import type { DatasetRecorder } from "./DatasetRecorder.js";
import type { DenialLog } from "./DenialLog.js";
import type { GoalChecker } from "./GoalChecker.js";
import type { ClaimCheck } from "./done/ClaimCheck.js";
import { LoopGuard } from "./LoopGuard.js";
import { PlanAhead, type Planned } from "./PlanAhead.js";
import {
  MISSING,
  type PlanStepArgs,
  type PlanStepResult,
  type PlanStepRunner,
} from "./PlanStepRunner.js";
import type { LoopOutcome } from "./RunResult.js";
import type { Observation, StateObserver } from "./StateObserver.js";
import type { LoopStart } from "./StepLoop.js";
import { StuckSteps } from "./StuckSteps.js";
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
  /** What the planner is shown of a page, with every variable's value masked. */
  request: (observation: Observation, history: readonly HistoryEntry[]) => PlanRequest;
  /** Weighs the planner's "done"; a new one for every phase. */
  newClaim: () => ClaimCheck;
  /** The goal as the user wrote it. */
  task: string;
  maxSteps: number;
  logger: Logger;
};

/**
 * A plan phase's result; `trace` lets the cascade continue the same run. `trouble` = the step it is
 * stuck on; absent when it ended for a reason no single step can fix.
 */
export type PlanOutcome = LoopOutcome & {
  final: Observation;
  trace: TraceRecorder;
  trouble?: string;
};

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
  failed: StuckSteps;
  /** Weighs the planner's "done". */
  claim: ClaimCheck;
};

type MissingStep = Parameters<NonNullable<PlanStepArgs["onMissing"]>>[1];

type End = Pick<LoopOutcome, "success" | "stuck" | "reason" | "evidence" | "doubtful"> & {
  trouble?: string;
};

const REACHED: End = { success: true, stuck: false, reason: "goal reached" };
const OUT_OF_STEPS: End = { success: false, stuck: false, reason: "max steps reached" };
const unproven = (reason: string): End => ({ success: false, stuck: false, reason });
const DENIED: End = { success: false, stuck: false, reason: "irreversible action denied" };
const stuck = (reason: string, trouble?: string): End => ({
  success: false,
  stuck: true,
  reason,
  ...(trouble === undefined ? {} : { trouble }),
});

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
      failed: new StuckSteps(),
      claim: this.parts.newClaim(),
    };
    await this.parts.dataset.capture(0);
    const end = await this.drive(run, signal).finally(() => run.ahead.drop());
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
      const verdict = await this.verdict(run, plan, signal);
      if (verdict) return verdict;
      if (plan.steps.length === 0) {
        run.careful = needsThought(run, plan);
        continue;
      }
      run.claim.workedOn();
      const followed = await this.follow(run, plan, signal);
      if (followed.end) return followed.end;
      if (this.parts.hasIsDone && run.steps >= run.maxSteps) return OUT_OF_STEPS;
      fruitless = followed.progress ? 0 : fruitless + 1;
      run.careful = needsCare(fruitless, followed);
      if (fruitless >= MAX_FRUITLESS_PLANS) {
        return stuck(`no progress with ${MAX_FRUITLESS_PLANS} plans in a row`, run.failed.trouble);
      }
    }
  }

  /** Whether this plan already ends the phase. An empty one does only after a careful attempt. */
  private async verdict(
    run: PlanRun,
    plan: PlanResult,
    signal: AbortSignal,
  ): Promise<End | undefined> {
    if (plan.done && !this.parts.hasIsDone) return this.weigh(run, plan, signal);
    if (plan.steps.length === 0 && run.claim.asks.doubts.length > 0)
      return unproven(run.claim.reason);
    if (run.steps >= run.maxSteps) return OUT_OF_STEPS;
    if (!plan.done && plan.steps.length === 0 && run.careful) {
      const why = `the planner sees no way forward: ${plan.reason}`;
      return stuck(why, run.failed.trouble ?? why);
    }
    if (plan.steps.length === 0) run.observation = await this.parts.observer.observe(signal);
    return undefined;
  }

  /** Holds a claim against the page as it is now; undefined = the planner has to answer again. */
  private async weigh(
    run: PlanRun,
    plan: PlanResult,
    signal: AbortSignal,
  ): Promise<End | undefined> {
    if (!run.actedBefore && run.steps === 0) {
      return stuck("the planner calls the goal done before any step");
    }
    const { observation: judged, guard } = run;
    const { history } = guard;
    // Late answers of the page count, too: an error, a dialog.
    run.observation = await this.parts.observer.observe(signal);
    const claim = { proof: plan.proof ?? [], judged, now: run.observation, history };
    const verdict = await run.claim.weigh(claim, signal);
    if (verdict.kind === "proved") return { ...REACHED, evidence: verdict.evidence };
    if (verdict.kind === "doubtful") return { ...REACHED, doubtful: true };
    if (verdict.kind === "unproven") return unproven(verdict.reason);
    this.parts.logger.warn("done claimed with doubts", {
      doubts: run.claim.asks.doubts.join("; "),
    });
    return undefined;
  }

  /** `missing` = a step that is about to be given up, not in the history yet. */
  private async plan(run: PlanRun, signal: AbortSignal, missing?: HistoryEntry): Promise<Planned> {
    const request = {
      careful: run.careful,
      unlisted: await this.parts.observer.hasBlindSpots(run.observation),
      ...run.claim.asks,
      ...this.parts.request(run.observation, [
        ...run.guard.history.recent(),
        ...(missing ? [missing] : []),
      ]),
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
  ): Promise<{ progress: boolean; end?: End; slip?: boolean }> {
    const planned = run.observation;
    let progress = false;
    for (const step of plan.steps) {
      if (run.steps >= run.maxSteps) break;
      const { goal, observation: current, guard } = run;
      const acted = run.actedBefore || run.steps > 0;
      const onMissing = this.planAhead(run, !progress, signal);
      const args = { goal, step, planned, current, guard, acted, stepNo: run.steps + 1, onMissing };
      const result = await this.parts.runner.run(args, signal);
      if (result.kind === "denied") return { progress, end: DENIED };
      const why = failureOf(result);
      const page = result.observation ?? run.observation;
      const again = why !== undefined && run.failed.note(step, page, why);
      run.observation = page;
      if (result.kind === "replan") {
        this.parts.logger.warn("leaving the plan", { why });
      } else {
        run.steps += 1;
        progress ||= result.progress;
        if (await this.isDone(run, signal)) return { progress, end: REACHED };
      }
      if (again) return { progress, end: stuckAgain(run) };
      if (why !== undefined) return { progress, slip: isSlip(result) };
    }
    return { progress };
  }

  /** Uses the time a missing element is looked for again to ask for the next plan. */
  private planAhead(
    run: PlanRun,
    careful: boolean,
    signal: AbortSignal,
  ): NonNullable<PlanStepArgs["onMissing"]> {
    return (observation, missing, why) => {
      // Missing a second time ends the phase, unless it turns up after all.
      if (run.failed.hasFailed(missing, observation)) return;
      const then = { ...run, observation, careful };
      run.llmCalls += 1;
      run.ahead.start(observation, signal, (s) => this.plan(then, s, missingEntry(missing, why)));
    };
  }

  private async isDone(run: PlanRun, signal: AbortSignal): Promise<boolean> {
    const args = { goal: this.parts.task, observation: run.observation, acted: true };
    return (await this.parts.checker.check(args, signal)).done;
  }
}

const isSlip = (result: PlanStepResult): boolean =>
  result.kind === "replan" && result.slip === true;

/** A plan that was only written wrong needs no more thought once that is said. */
const needsCare = (fruitless: number, { slip }: { slip?: boolean }): boolean =>
  fruitless > 0 && slip !== true;

/** After an answer without steps: a claim that was turned down may get a quick second answer first. */
const needsThought = ({ claim }: PlanRun, { done }: PlanResult): boolean =>
  !done || claim.needsThought;

/** Why the plan cannot go on after this step, if it cannot. */
function failureOf(result: Exclude<PlanStepResult, { kind: "denied" }>): string | undefined {
  if (result.kind === "replan") return result.why;
  return result.follow ? undefined : "had no visible effect";
}

const stuckAgain = (run: PlanRun): End =>
  stuck(`the same step failed twice: ${run.failed.trouble}`, run.failed.trouble);

function missingEntry(step: MissingStep, why = MISSING): HistoryEntry {
  return { kind: step.kind, role: "element", name: step.target, outcome: "failed", why };
}
