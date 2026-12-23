import type { Goal } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import type { LoopOutcome, RunOutcome } from "./RunResult.js";
import type { ReplayOutcome, Replayer } from "./Replayer.js";
import type { RecoveryPolicy } from "./RecoveryPolicy.js";
import type { LoopStart } from "./StepLoop.js";
import type { PlanOutcome } from "./PlanLoop.js";

export type OrchestratorParts = {
  replayer: Pick<Replayer, "run">;
  logger: Logger;
  /** Plan phase between replay and the cascade; absent = straight to the cascade. */
  plan?: (goal: Goal, signal: AbortSignal, start: LoopStart) => Promise<PlanOutcome>;
  /** The run's step budget, shared by the plan phase and the cascade. */
  maxSteps: number;
  /** Runs the M3 cascade loop from the given start; `attempt` > 0 is a recovery retry. */
  loop: (
    goal: Goal,
    signal: AbortSignal,
    start: LoopStart,
    attempt: number,
  ) => Promise<LoopOutcome>;
  /** Goes back to a known good state when the loop is stuck; absent = no recovery. */
  recovery?: RecoveryPolicy;
};

/**
 * Rung 1 first; whatever replay cannot finish goes to the plan phase, and only when that is stuck
 * to the cascade from the current state.
 */
export class RunOrchestrator {
  constructor(private readonly parts: OrchestratorParts) {}

  async run(goal: Goal, signal: AbortSignal, mode: { fallback: boolean }): Promise<RunOutcome> {
    const replay = await this.tryReplay(goal, signal);
    if (replay.status !== "handoff" || !mode.fallback) return replayResult(replay);
    const first: LoopStart = {
      observation: replay.observation,
      acted: replay.steps > 0,
      ...this.parts.recovery?.carry,
    };
    const replayed = replayResult(replay);
    const plan = this.parts.plan;
    if (!plan) return this.cascade({ goal, signal }, replayed, { start: first, planSteps: 0 });
    const planned = await plan(goal, signal, first);
    const soFar = combine(replayed, planned);
    if (!planned.stuck) return soFar;
    this.parts.logger.warn("plan phase stuck, using the cascade", { why: planned.reason });
    const start: LoopStart = {
      ...first,
      ...planned.carry,
      observation: planned.final,
      acted: first.acted === true || planned.steps > 0,
      maxSteps: this.parts.maxSteps - planned.steps,
    };
    return this.cascade({ goal, signal }, soFar, { start, planSteps: planned.steps });
  }

  private async cascade(
    run: { goal: Goal; signal: AbortSignal },
    soFar: RunOutcome,
    from: { start: LoopStart; planSteps: number },
  ): Promise<RunOutcome> {
    const loop = await this.parts.loop(run.goal, run.signal, from.start, 0);
    const steps = from.planSteps + loop.steps;
    return this.retryWhileStuck(run, combine(soFar, loop), { ...loop, steps });
  }

  /** Recovery: while the loop ends stuck, go back to a known good state and run it again. */
  private async retryWhileStuck(
    run: { goal: Goal; signal: AbortSignal },
    first: RunOutcome,
    firstLoop: LoopOutcome,
  ): Promise<RunOutcome> {
    const policy = this.parts.recovery;
    let total = first;
    let loop = firstLoop;
    let loopSteps = loop.steps;
    let skipped = "";
    while (policy && loop.stuck && !run.signal.aborted) {
      const trail = total.transitions;
      const decision = await policy.recover({ ...run, trail, outcome: loop, loopSteps });
      if (decision.kind === "skip") {
        skipped = `; recovery skipped: ${decision.why}`;
        break;
      }
      this.parts.logger.warn("stuck, recovering", { to: decision.target });
      loop = await this.parts.loop(run.goal, run.signal, decision.start, policy.made);
      total = combine(total, loop);
      loopSteps += loop.steps;
    }
    const made = policy?.made ?? 0;
    const after = made > 0 ? ` (after ${made} recovery attempt${made === 1 ? "" : "s"})` : "";
    return { ...total, reason: `${total.reason}${after}${skipped}`, recoveries: made };
  }

  /** A crashing rung 1 never aborts the run: it just hands over with nothing replayed. */
  private async tryReplay(goal: Goal, signal: AbortSignal): Promise<ReplayOutcome | HandoffNow> {
    try {
      return await this.parts.replayer.run(goal, signal);
    } catch (error) {
      if (signal.aborted) throw error;
      this.parts.logger.warn("replay failed, using the cascade", { error: String(error) });
      return { status: "handoff", steps: 0, transitions: [], reason: String(error) };
    }
  }
}

type HandoffNow = Pick<ReplayOutcome, "steps" | "transitions" | "reason"> & {
  status: "handoff";
  observation?: undefined;
};

function replayResult(replay: ReplayOutcome | HandoffNow): RunOutcome {
  return {
    success: replay.status === "success",
    steps: replay.steps,
    llmCalls: 0,
    transitions: replay.transitions,
    reason: replay.status === "handoff" ? `no replay: ${replay.reason}` : replay.reason,
  };
}

/** `next` continues `previous`: counters add up, the final verdict is the latest one's. */
function combine(previous: RunOutcome, next: RunOutcome): RunOutcome {
  return {
    success: next.success,
    steps: previous.steps + next.steps,
    llmCalls: previous.llmCalls + next.llmCalls,
    transitions: [...previous.transitions, ...next.transitions],
    reason: next.reason,
  };
}
