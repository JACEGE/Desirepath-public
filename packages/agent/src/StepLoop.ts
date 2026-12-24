import type { Candidate, DecisionModel, DecisionResult, Goal } from "@desirepath/core";
import { OperationAbortedError } from "@desirepath/core";
import type { DecisionRecorder, Logger } from "@desirepath/decision";
import { type ActionResolver, type ResolvedAction, kindOf } from "./ActionResolver.js";
import type { DatasetRecorder } from "./DatasetRecorder.js";
import type { GoalChecker } from "./GoalChecker.js";
import { LoopGuard } from "./LoopGuard.js";
import { MAX_STALLED_STEPS, type RunHistory } from "./RunHistory.js";
import type { LoopOutcome } from "./RunResult.js";
import type { Observation, StateObserver } from "./StateObserver.js";
import type { StepActor } from "./StepActor.js";
import type { TraceRecorder } from "./TraceRecorder.js";
import { storeDecision } from "./storeDecision.js";
import { actAndRecord } from "./actAndRecord.js";
import { verbatimGoal } from "./verbatimGoal.js";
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
  /** The goal as the user wrote it: what models see. `goal` in run() is only the graph key. */
  task: string;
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
  /** What the run already did, when the plan phase ran before this loop. */
  history?: RunHistory;
  /** The run's recorder, so the graph sees one trace; only this loop's steps are reported. */
  trace?: TraceRecorder;
  /** True after a step = stop there (the planner takes over again once the page changed). */
  handBack?: (from: Observation, to: Observation) => boolean;
};

/** perceive -> decide -> gate -> act -> perceive -> record, until done or out of steps. */
export class StepLoop {
  constructor(private readonly parts: StepLoopParts) {}

  async run(goal: Goal, signal: AbortSignal, start: LoopStart = {}): Promise<LoopOutcome> {
    const tally: Tally = {
      llmCalls: 0,
      steps: 0,
      guard: new LoopGuard(start.blocked, start.avoid, this.parts.gate.denials, start.history),
      denied: false,
    };
    const maxSteps = start.maxSteps ?? this.parts.maxSteps;
    const trace = start.trace ?? this.parts.trace;
    const earlier = trace.transitions.length;
    let reason = "max steps reached";
    let success = false;
    let handedBack = false;
    let observation = await this.first(start, signal);
    await this.parts.dataset.capture(0);
    for (let i = 0; i <= maxSteps; i++) {
      const check = await this.parts.checker.check(
        { goal: this.parts.task, observation, acted: start.acted === true || tally.steps > 0 },
        signal,
      );
      tally.llmCalls += check.llmCalls;
      if (check.done) {
        success = true;
        reason = "goal reached";
        break;
      }
      if (i === maxSteps) break;
      if (handedBack) {
        reason = "handed back to the planner";
        break;
      }
      const outcome = await this.step({ goal, observation, tally, trace }, signal);
      if (outcome.kind === "stop") {
        reason = outcome.reason;
        break;
      }
      handedBack = start.handBack?.(observation, outcome.observation) === true;
      observation = outcome.observation;
    }
    return {
      success,
      steps: tally.steps,
      llmCalls: tally.llmCalls,
      transitions: trace.transitions.slice(earlier),
      reason,
      stuck: !success && !tally.denied,
      final: observation,
    };
  }

  /** The observation to start from; a taken-over history starts counting stalls afresh. */
  private first(start: LoopStart, signal: AbortSignal): Promise<Observation> {
    start.history?.resume();
    const { observer } = this.parts;
    return start.observation
      ? observer.enrich(start.observation, signal)
      : observer.observe(signal);
  }

  private async step(
    args: { goal: Goal; observation: Observation; tally: Tally; trace: TraceRecorder },
    signal: AbortSignal,
  ): Promise<StepOutcome> {
    const { goal, observation, tally, trace } = args;
    const open = tally.guard.open(observation);
    if (open.length === 0) return { kind: "stop", reason: "no actionable candidates left" };
    const decision = await this.parts.decision.decide(
      {
        goal: verbatimGoal(this.parts.task),
        state: observation.state,
        candidates: open,
        history: tally.guard.history.recent(),
      },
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
      .resolve({ candidate, goal: verbatimGoal(this.parts.task), label: decision.label }, signal)
      .catch((error: unknown) => {
        if (signal.aborted) throw new OperationAbortedError("Run aborted", { cause: error });
        return String(error);
      });
    if (typeof resolved === "string") {
      tally.guard.history.fail({ kind: kindOf(candidate), candidate });
      return block(`could not resolve action: ${resolved}`);
    }
    tally.llmCalls += resolved.usedLlm ? 1 : 0;
    const verdict = await this.gate(resolved, candidate);
    if (verdict !== "ok") {
      tally.denied = true;
      // The same control again, only drawn elsewhere: nothing else is left that the user allows.
      if (verdict === "repeat") return { kind: "stop", reason: REPEAT_DENIED };
      return block("irreversible action denied");
    }
    const gated = { goal, observation, candidate, resolved, tally, block, decision, trace };
    return this.execute(gated, signal);
  }

  private async execute(
    args: {
      goal: Goal;
      observation: Observation;
      candidate: Candidate;
      resolved: ResolvedAction;
      tally: Tally;
      decision: ChoiceDecision;
      trace: TraceRecorder;
      block: (why: string) => StepOutcome;
    },
    signal: AbortSignal,
  ): Promise<StepOutcome> {
    const { goal, observation, candidate, resolved, tally } = args;
    const acted = await actAndRecord(
      this.parts,
      {
        goal,
        from: observation,
        candidate,
        resolved,
        decidedBy: args.decision.decidedBy,
        label: args.decision.label,
        history: tally.guard.history,
        trace: args.trace,
        stepNo: tally.steps + 1,
      },
      signal,
    );
    if (!acted.ok) {
      tally.guard.history.fail({ kind: kindOf(candidate), candidate, resolved }, acted.why);
      args.block(`action failed: ${acted.error}`);
      // What came in the way is new on the page.
      return { kind: "next", observation: await this.parts.observer.observe(signal) };
    }
    tally.steps += 1;
    if (tally.guard.history.isStalled) return { kind: "stop", reason: STALLED_REASON };
    if (!acted.progress && !acted.busy) tally.guard.block(observation, candidate);
    return { kind: "next", observation: acted.to };
  }

  private gate(resolved: ResolvedAction, candidate: Candidate): Promise<Verdict> {
    return this.parts.gate.check({ action: resolved.action, candidate, phase: "step" });
  }
}
