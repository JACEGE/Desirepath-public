import type { Goal } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import type { RunOutcome } from "./RunResult.js";
import type { ReplayOutcome, Replayer } from "./Replayer.js";
import type { LoopStart } from "./StepLoop.js";

export type OrchestratorParts = {
  replayer: Pick<Replayer, "run">;
  logger: Logger;
  /** Runs the M3 cascade loop from the given start. */
  loop: (goal: Goal, signal: AbortSignal, start: LoopStart) => Promise<RunOutcome>;
};

/** Rung 1 first; whatever replay cannot finish is handed to the cascade from the current state. */
export class RunOrchestrator {
  constructor(private readonly parts: OrchestratorParts) {}

  async run(goal: Goal, signal: AbortSignal, mode: { fallback: boolean }): Promise<RunOutcome> {
    const replay = await this.tryReplay(goal, signal);
    if (replay.status !== "handoff" || !mode.fallback) return replayResult(replay);
    const rest = await this.parts.loop(goal, signal, {
      observation: replay.observation,
      acted: replay.steps > 0,
    });
    return {
      ...rest,
      steps: replay.steps + rest.steps,
      transitions: [...replay.transitions, ...rest.transitions],
    };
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
