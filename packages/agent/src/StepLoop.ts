import type {
  Candidate,
  DecidedBy,
  DecisionModel,
  DecisionRecord,
  Goal,
  Transition,
} from "@desirepath/core";
import { OperationAbortedError } from "@desirepath/core";
import type { DecisionRecorder, Logger } from "@desirepath/decision";
import type { ActionResolver, ResolvedAction } from "./ActionResolver.js";
import type { DatasetRecorder } from "./DatasetRecorder.js";
import type { GoalChecker } from "./GoalChecker.js";
import { MAX_STALLED_STEPS, RunHistory } from "./RunHistory.js";
import type { RunOutcome } from "./RunResult.js";
import type { Observation, StateObserver } from "./StateObserver.js";
import type { StepActor } from "./StepActor.js";
import type { TraceRecorder } from "./TraceRecorder.js";
import { type ConfirmFn, irreversibleReason, isConfirmed } from "./irreversible.js";

export type StepLoopParts = {
  observer: StateObserver;
  decision: DecisionModel;
  resolver: ActionResolver;
  actor: StepActor;
  checker: GoalChecker;
  trace: TraceRecorder;
  dataset: DatasetRecorder;
  logger: Logger;
  maxSteps: number;
  confirm?: ConfirmFn;
  decisionRecorder?: DecisionRecorder;
};

type Tally = { llmCalls: number; steps: number; blocked: Set<string>; history: RunHistory };
const STALLED_REASON = `no progress: ${MAX_STALLED_STEPS} steps in a row had no visible effect`;
type StepOutcome = { kind: "stop"; reason: string } | { kind: "next"; observation: Observation };

/** Where the loop starts: an existing observation, and whether replay already acted. */
export type LoopStart = { observation?: Observation; acted?: boolean };

/** perceive -> decide -> gate -> act -> perceive -> record, until done or out of steps. */
export class StepLoop {
  constructor(private readonly parts: StepLoopParts) {}

  async run(goal: Goal, signal: AbortSignal, start: LoopStart = {}): Promise<RunOutcome> {
    const tally: Tally = { llmCalls: 0, steps: 0, blocked: new Set(), history: new RunHistory() };
    let reason = "max steps reached";
    let success = false;
    let observation = start.observation ?? (await this.parts.observer.observe(signal));
    await this.parts.dataset.capture(0);
    for (let i = 0; i <= this.parts.maxSteps; i++) {
      const check = await this.parts.checker.check(
        { goal, observation, acted: start.acted === true || tally.steps > 0 },
        signal,
      );
      tally.llmCalls += check.llmCalls;
      if (check.done) {
        success = true;
        reason = "goal reached";
        break;
      }
      if (i === this.parts.maxSteps) break;
      const outcome = await this.step({ goal, observation, tally }, signal);
      if (outcome.kind === "stop") {
        reason = outcome.reason;
        break;
      }
      observation = outcome.observation;
    }
    await this.parts.trace.finish(success);
    return {
      success,
      steps: tally.steps,
      llmCalls: tally.llmCalls,
      transitions: [...this.parts.trace.transitions],
      reason,
    };
  }

  private async step(
    args: { goal: Goal; observation: Observation; tally: Tally },
    signal: AbortSignal,
  ): Promise<StepOutcome> {
    const { goal, observation, tally } = args;
    const open = observation.candidates.filter(
      (c) =>
        !tally.blocked.has(blockKey(observation, c)) && !tally.history.alreadyDone(observation, c),
    );
    if (open.length === 0) return { kind: "stop", reason: "no actionable candidates left" };
    const decision = await this.parts.decision.decide(
      { goal, state: observation.state, candidates: open, history: tally.history.recent() },
      signal,
    );
    if (decision.kind === "none")
      return { kind: "stop", reason: `no decision: ${decision.reason}` };
    if (decision.decidedBy === "llm" || decision.decidedBy === "vision") tally.llmCalls += 1;
    const candidate = decision.candidate ?? open.find((c) => c.id === decision.candidateId);
    if (!candidate) return { kind: "stop", reason: `unknown candidate ${decision.candidateId}` };
    await this.storeDecision({ goal, observation, open, decision, candidate });
    const block = (why: string): StepOutcome => {
      this.parts.logger.warn(why, { candidate: candidate.name });
      tally.blocked.add(blockKey(observation, candidate));
      return { kind: "next", observation };
    };
    const resolved = await this.parts.resolver
      .resolve({ candidate, goal }, signal)
      .catch((error: unknown) => {
        if (signal.aborted) throw new OperationAbortedError("Run aborted", { cause: error });
        return String(error);
      });
    if (typeof resolved === "string") return block(`could not resolve action: ${resolved}`);
    tally.llmCalls += resolved.usedLlm ? 1 : 0;
    if (!(await this.allowed(resolved, candidate))) return block("irreversible action denied");
    return this.execute(
      { goal, observation, candidate, resolved, tally, block, decidedBy: decision.decidedBy },
      signal,
    );
  }

  private async execute(
    args: {
      goal: Goal;
      observation: Observation;
      candidate: Candidate;
      resolved: ResolvedAction;
      tally: Tally;
      decidedBy: DecidedBy;
      block: (why: string) => StepOutcome;
    },
    signal: AbortSignal,
  ): Promise<StepOutcome> {
    const { goal, observation, candidate, resolved, tally } = args;
    const outcome = await this.parts.actor.act(
      { exec: resolved.exec, role: candidate.role },
      signal,
    );
    if (!outcome.ok) return args.block(`action failed: ${outcome.error}`);
    tally.steps += 1;
    const next = await this.parts.observer.observe(signal);
    const progress = tally.history.record({ from: observation, to: next, candidate, resolved });
    await this.parts.dataset.capture(tally.steps);
    await this.parts.trace.record(
      toTransition({
        goal,
        from: observation,
        to: next,
        resolved,
        outcome,
        decidedBy: args.decidedBy,
      }),
    );
    if (tally.history.isStalled) return { kind: "stop", reason: STALLED_REASON };
    if (!progress) tally.blocked.add(blockKey(observation, candidate));
    return { kind: "next", observation: next };
  }

  private async allowed(resolved: ResolvedAction, candidate: Candidate): Promise<boolean> {
    if (resolved.action.kind !== "click") return true;
    const why = irreversibleReason(candidate);
    if (why === undefined) return true;
    const ok = await isConfirmed(resolved.action, this.parts.confirm);
    this.parts.logger.warn(`irreversible action "${why}" ${ok ? "confirmed" : "denied"}`, {
      candidate: candidate.name,
    });
    return ok;
  }

  private async storeDecision(args: {
    goal: Goal;
    observation: Observation;
    open: Candidate[];
    decision: { candidateId: string; confidence: number; decidedBy: string };
    candidate: Candidate;
  }): Promise<void> {
    const { decision } = args;
    const recorder = this.parts.decisionRecorder;
    if (!recorder || (decision.decidedBy !== "llm" && decision.decidedBy !== "ranker")) return;
    const record: DecisionRecord = {
      state: args.observation.state,
      goal: args.goal,
      candidates: args.open,
      chosenId: args.candidate.id,
      decidedBy: decision.decidedBy,
      confidence: decision.confidence,
    };
    await recorder.record(record).catch((error: unknown) => {
      this.parts.logger.warn("could not store decision record", { error: String(error) });
    });
  }
}

function blockKey(observation: Observation, candidate: Candidate): string {
  return `${observation.state.hash}|${candidate.locator}`;
}

function toTransition(args: {
  goal: Goal;
  from: Observation;
  to: Observation;
  resolved: ResolvedAction;
  outcome: { durationMs: number; sideEffect: boolean };
  decidedBy: Transition["decidedBy"];
}): Transition {
  return {
    from: args.from.state,
    goal: args.goal,
    action: args.resolved.action,
    to: args.to.state,
    sideEffect: args.outcome.sideEffect,
    requires: false,
    cost: { medianDurationMs: args.outcome.durationMs, successRate: 1 },
    stats: { hits: 1, failures: 0, lastSeen: new Date().toISOString() },
    decidedBy: args.decidedBy,
  };
}
