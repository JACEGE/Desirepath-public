import { HumanCheckError } from "./humanCheck.js";
import type { Goal } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import type { LoopOutcome, RunOutcome } from "./RunResult.js";
import type { ReplayOutcome, Replayer } from "./Replayer.js";
import { RunHistory } from "./RunHistory.js";
import type { RecoveryPolicy } from "./RecoveryPolicy.js";
import type { LoopStart } from "./StepLoop.js";

export type OrchestratorParts = {
  replayer: Pick<Replayer, "run">;
  logger: Logger;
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

/** Rung 1 first; whatever replay cannot finish is handed to the cascade from the current state. */
export class RunOrchestrator {
  constructor(private readonly parts: OrchestratorParts) {}

  async run(goal: Goal, signal: AbortSignal, mode: { fallback: boolean }): Promise<RunOutcome> {
    const replay = await this.tryReplay(goal, signal);
    if (replay.status !== "handoff" || !mode.fallback) return replayResult(replay);
    const first: LoopStart = {
      observation: replay.observation,
      acted: replay.steps > 0,
      history: RunHistory.ofReplay(replay.transitions),
      ...this.parts.recovery?.carry,
    };
    const loop = await this.parts.loop(goal, signal, first, 0);
    const { transitions: path, reason: handedOver } = replay;
    const replayed = { ...replayResult(replay), path, handedOver };
    return this.retryWhileStuck({ goal, signal }, combine(replayed, loop), loop);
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
      const trail = total.path ?? [];
      const decision = await policy.recover({ ...run, trail, outcome: loop, loopSteps });
      if (decision.kind === "skip") {
        skipped = `; recovery skipped: ${decision.why}`;
        break;
      }
      this.parts.logger.warn("stuck, recovering", { to: decision.target });
      loop = await this.parts.loop(run.goal, run.signal, decision.start, policy.made);
      total = combine({ ...total, path: trail.slice(0, decision.index) }, loop);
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
      if (signal.aborted || error instanceof HumanCheckError) throw error;
      this.parts.logger.warn("replay failed, using the cascade", { error: String(error) });
      return {
        status: "handoff",
        steps: 0,
        transitions: [],
        outdated: [],
        refuted: [],
        reason: String(error),
      };
    }
  }
}

type HandoffNow = Pick<
  ReplayOutcome,
  "steps" | "transitions" | "reason" | "outdated" | "refuted"
> & {
  status: "handoff";
  observation?: undefined;
};

function replayResult(replay: ReplayOutcome | HandoffNow): RunOutcome {
  return {
    success: replay.status === "success",
    steps: replay.steps,
    llmCalls: 0,
    transitions: replay.transitions,
    outdated: replay.outdated,
    refuted: replay.refuted,
    reason: replay.status === "handoff" ? `no replay: ${replay.reason}` : replay.reason,
  };
}

/** `next` continues `previous`: counters and steps add up, the final verdict is the latest one's. */
function combine(previous: RunOutcome, next: LoopOutcome): RunOutcome {
  return {
    success: next.success,
    steps: previous.steps + next.steps,
    llmCalls: previous.llmCalls + next.llmCalls,
    transitions: [...previous.transitions, ...next.transitions],
    path: [...(previous.path ?? []), ...next.transitions],
    outdated: previous.outdated,
    refuted: previous.refuted,
    handedOver: previous.handedOver,
    goalState: next.final?.state,
    evidence: next.evidence,
    doubtful: next.doubtful,
    reason: next.reason,
  };
}
