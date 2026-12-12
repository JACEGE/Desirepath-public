import type { Candidate, DecisionModel, DecisionResult, Goal } from "@desirepath/core";
import { OperationAbortedError } from "@desirepath/core";
import type { DecisionRecorder, Logger } from "@desirepath/decision";
import type { ActionResolver, ResolvedAction } from "./ActionResolver.js";
import type { DatasetRecorder } from "./DatasetRecorder.js";
import type { GoalChecker } from "./GoalChecker.js";
import { LoopGuard } from "./LoopGuard.js";
import { MAX_STALLED_STEPS } from "./RunHistory.js";
import type { LoopOutcome } from "./RunResult.js";
import type { Observation, StateObserver } from "./StateObserver.js";
import type { StepActor } from "./StepActor.js";
import type { TraceRecorder } from "./TraceRecorder.js";
import { storeDecision } from "./storeDecision.js";
import { toTransition } from "./toTransition.js";
import type { ClickGate, Verdict } from "./ClickGate.js";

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
  /** The run's irreversible-click gate and its denials, shared with replay and recovery. */
  gate: ClickGate;
  decisionRecorder?: DecisionRecorder;
};

type Tally = {
  llmCalls: number;
  steps: number;
  guard: LoopGuard;
  denied: boolean;
};
const REPEAT_DENIED = "the only way forward is an irreversible action denied earlier in this run";
const STALLED_REASON = `no progress: ${MAX_STALLED_STEPS} steps in a row had no visible effect`;
type ChoiceDecision = Extract<DecisionResult, { kind: "choice" }>;
type StepOutcome = { kind: "stop"; reason: string } | { kind: "next"; observation: Observation };

/** Where the loop starts: an existing observation, and whether replay already acted. */
export type LoopStart = {
  observation?: Observation;
  acted?: boolean;
  /** No-effect/failed candidates, shared and filled by this loop (carried over by recovery). */
  blocked?: Set<string>;
  /** Candidates never to offer (avoidKey), e.g. the step that led into a dead end. */
  avoid?: ReadonlySet<string>;
  /** Iteration budget of this run; defaults to the configured maxSteps. */
  maxSteps?: number;
};

/** perceive -> decide -> gate -> act -> perceive -> record, until done or out of steps. */
export class StepLoop {
  constructor(private readonly parts: StepLoopParts) {}

  async run(goal: Goal, signal: AbortSignal, start: LoopStart = {}): Promise<LoopOutcome> {
    const tally: Tally = {
      llmCalls: 0,
      steps: 0,
      guard: new LoopGuard(start.blocked, start.avoid, this.parts.gate.denials),
      denied: false,
    };
    const maxSteps = start.maxSteps ?? this.parts.maxSteps;
    let reason = "max steps reached";
    let success = false;
    let observation = start.observation
      ? await this.parts.observer.enrich(start.observation, signal)
      : await this.parts.observer.observe(signal);
    await this.parts.dataset.capture(0);
    for (let i = 0; i <= maxSteps; i++) {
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
      if (i === maxSteps) break;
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
      stuck: !success && !tally.denied,
      final: observation,
    };
  }

  private async step(
    args: { goal: Goal; observation: Observation; tally: Tally },
    signal: AbortSignal,
  ): Promise<StepOutcome> {
    const { goal, observation, tally } = args;
    const open = tally.guard.open(observation);
    if (open.length === 0) return { kind: "stop", reason: "no actionable candidates left" };
    const decision = await this.parts.decision.decide(
      { goal, state: observation.state, candidates: open, history: tally.guard.history.recent() },
      signal,
    );
    if (decision.kind === "none")
      return { kind: "stop", reason: `no decision: ${decision.reason}` };
    if (decision.decidedBy === "llm" || decision.decidedBy === "vision") tally.llmCalls += 1;
    const candidate = decision.candidate ?? open.find((c) => c.id === decision.candidateId);
    if (!candidate) return { kind: "stop", reason: `unknown candidate ${decision.candidateId}` };
    await storeDecision(this.parts.decisionRecorder, this.parts.logger, {
      goal,
      observation,
      open,
      decision,
      candidate,
    });
    const block = (why: string): StepOutcome => {
      this.parts.logger.warn(why, { candidate: candidate.name });
      tally.guard.block(observation, candidate);
      return { kind: "next", observation };
    };
    const resolved = await this.parts.resolver
      .resolve({ candidate, goal, label: decision.label }, signal)
      .catch((error: unknown) => {
        if (signal.aborted) throw new OperationAbortedError("Run aborted", { cause: error });
        return String(error);
      });
    if (typeof resolved === "string") return block(`could not resolve action: ${resolved}`);
    tally.llmCalls += resolved.usedLlm ? 1 : 0;
    const verdict = await this.gate(resolved, candidate);
    if (verdict !== "ok") {
      tally.denied = true;
      // The same control again, only drawn elsewhere: nothing else is left that the user allows.
      if (verdict === "repeat") return { kind: "stop", reason: REPEAT_DENIED };
      return block("irreversible action denied");
    }
    return this.execute({ goal, observation, candidate, resolved, tally, block, decision }, signal);
  }

  private async execute(
    args: {
      goal: Goal;
      observation: Observation;
      candidate: Candidate;
      resolved: ResolvedAction;
      tally: Tally;
      decision: ChoiceDecision;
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
    const progress = tally.guard.history.record({
      from: observation,
      to: next,
      candidate,
      resolved,
      label: args.decision.label,
    });
    await this.parts.dataset.capture(tally.steps);
    await this.parts.trace.record(
      toTransition({
        goal,
        from: observation,
        to: next,
        resolved,
        outcome,
        decidedBy: args.decision.decidedBy,
      }),
    );
    if (tally.guard.history.isStalled) return { kind: "stop", reason: STALLED_REASON };
    if (!progress) tally.guard.block(observation, candidate);
    return { kind: "next", observation: next };
  }

  private gate(resolved: ResolvedAction, candidate: Candidate): Promise<Verdict> {
    return this.parts.gate.check({ action: resolved.action, candidate, phase: "step" });
  }
}
