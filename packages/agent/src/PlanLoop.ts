import type { Candidate, Goal, HistoryEntry, PlanResult } from "@desirepath/core";
import { LoopGuard } from "./LoopGuard.js";
import {
  type Followed,
  type PlanLoopParts,
  type PlanOutcome,
  type PlanRun,
  isSlip,
  needsCare,
  needsThought,
  stuckAgain,
} from "./PlanRun.js";
import { PlanAhead, type Planned } from "./PlanAhead.js";
import {
  type PlanStepArgs,
  type PlanStepResult,
  failureOf,
  missingEntry,
} from "./PlanStepRunner.js";
import { DENIED, type End, OUT_OF_STEPS, REACHED, stuck, unproven } from "./RunResult.js";
import type { LoopStart } from "./StepLoop.js";
import { StuckSteps } from "./StuckSteps.js";

/** Plans in a row that changed nothing before the plan phase gives up. */
const MAX_FRUITLESS_PLANS = 2;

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
      fruitless: 0,
      careful: false,
      ahead: new PlanAhead(),
      failed: new StuckSteps(),
      claim: this.parts.newClaim(),
    };
    await this.parts.dataset.capture(0);
    const end = await this.drive(run, signal).finally(() => {
      run.ahead.drop();
      this.parts.watch.drop();
    });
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
    for (;;) {
      const ahead = run.ahead.take(run.observation);
      const plan = await (ahead ?? this.plan(run, signal));
      if (typeof plan === "string") return stuck(plan);
      const verdict = await this.verdict(run, plan, signal);
      if (verdict) return verdict;
      const insists = this.parts.watch.insists(plan.steps);
      if (plan.steps.length === 0 || insists) {
        run.careful = insists || needsThought(run.claim, plan);
        continue;
      }
      run.claim.workedOn();
      const followed = await this.follow(run, plan, signal);
      const end = followed.end ?? this.afterPlan(run, followed);
      if (end) return end;
    }
  }

  /** Whether to plan again after a plan was followed, and how. */
  private afterPlan(run: PlanRun, followed: Followed): End | undefined {
    if (this.parts.hasIsDone && run.steps >= run.maxSteps) return OUT_OF_STEPS;
    if (this.parts.watch.objections.length > 0) {
      run.ahead.drop();
      run.careful = false;
      return undefined;
    }
    run.fruitless = followed.progress ? 0 : run.fruitless + 1;
    run.careful = needsCare(run.fruitless, followed);
    if (run.fruitless < MAX_FRUITLESS_PLANS) return undefined;
    return stuck(`no progress with ${MAX_FRUITLESS_PLANS} plans in a row`, run.failed.trouble);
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
      objections: this.parts.watch.objections,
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

  /** Runs the plan's steps until it is used up, the page no longer fits it or a step seems wrong. */
  private async follow(run: PlanRun, plan: PlanResult, signal: AbortSignal): Promise<Followed> {
    const planned = run.observation;
    const { watch } = this.parts;
    watch.begin(plan.steps, planned, run.guard.history.recent());
    let progress = false;
    for (const step of plan.steps) {
      if (run.steps >= run.maxSteps) break;
      const onMissing = this.planAhead(run, !progress, signal);
      const result = await this.runStep(run, { step, planned, onMissing }, signal);
      if (result.kind === "denied") return { progress, end: DENIED };
      if (result.kind === "objected") {
        run.observation = result.observation;
        return { progress };
      }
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
    await watch.passed();
    return { progress };
  }

  private runStep(
    run: PlanRun,
    planned: Pick<PlanStepArgs, "step" | "planned" | "onMissing">,
    signal: AbortSignal,
  ): Promise<PlanStepResult> {
    const { goal, observation: current, guard } = run;
    const { watch, runner } = this.parts;
    watch.arrive(planned.step, current, guard.history.recent());
    const allows = (candidate: Candidate) => watch.allows(planned.step, candidate);
    const acted = run.actedBefore || run.steps > 0;
    return runner.run(
      { ...planned, goal, current, guard, acted, stepNo: run.steps + 1, allows },
      signal,
    );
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
