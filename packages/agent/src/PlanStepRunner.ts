import type { Action, Candidate, DecidedBy, Goal, PlanStep, StepGrounder } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import { type ResolvedAction, elementTarget } from "./ActionResolver.js";
import { type ActParts, actAndRecord } from "./actAndRecord.js";
import type { ClickGate } from "./ClickGate.js";
import type { LoopGuard } from "./LoopGuard.js";
import { planCandidates, pressField, pressOffers, relocate } from "./planTarget.js";
import { plannedValue } from "./planValue.js";
import type { Observation } from "./StateObserver.js";
import type { TraceRecorder } from "./TraceRecorder.js";
import { verbatimGoal } from "./verbatimGoal.js";

export type PlanStepParts = ActParts & {
  grounder: StepGrounder;
  gate: ClickGate;
  trace: TraceRecorder;
  variables: Readonly<Record<string, string>>;
  /** The goal as the user wrote it. */
  task: string;
  logger: Logger;
};

export type PlanStepArgs = {
  goal: Goal;
  step: PlanStep;
  /** The observation the plan was made on, and the current one. */
  planned: Observation;
  current: Observation;
  guard: LoopGuard;
  stepNo: number;
};

export type PlanStepResult =
  /** `follow` = the plan still fits: go on with its next step. */
  | { kind: "acted"; observation: Observation; progress: boolean; follow: boolean }
  /** The page is not as planned (or the step does not work): ask the planner again. */
  | { kind: "replan"; why: string }
  | { kind: "denied" };

type Target = { candidate: Candidate; decidedBy: DecidedBy };

/** One planned step: locate, resolve the value, gate, act, observe, record. */
export class PlanStepRunner {
  constructor(private readonly parts: PlanStepParts) {}

  async run(args: PlanStepArgs, signal: AbortSignal): Promise<PlanStepResult> {
    const { step, current, guard } = args;
    const target = await this.locate(args, signal);
    if (!target) return replan(`"${step.target}" is not on the page`);
    const { candidate, decidedBy } = target;
    if (guard.isBlocked(current, candidate)) {
      return replan(`"${step.target}" had no effect on this page before`);
    }
    const resolved = this.resolve(step, candidate);
    if (!resolved) return replan(`no usable value for "${step.target}"`);
    const { action } = resolved;
    const verdict = await this.parts.gate.check({ action, candidate, phase: "step" });
    if (verdict !== "ok") return { kind: "denied" };
    const acted = await actAndRecord(
      this.parts,
      {
        goal: args.goal,
        from: current,
        candidate,
        resolved,
        decidedBy,
        history: guard.history,
        trace: this.parts.trace,
        stepNo: args.stepNo,
        countContent: true,
      },
      signal,
    );
    if (!acted.ok) {
      // The error text may quote the typed value, so it is not passed on.
      guard.block(current, candidate);
      return replan(`${step.kind} "${step.target}" failed`);
    }
    // Typing the same value again changes nothing visible; the next step may still need it.
    const follow = acted.progress || step.kind === "fill" || step.kind === "select";
    if (!follow) guard.block(current, candidate);
    return { kind: "acted", observation: acted.to, progress: acted.progress, follow };
  }

  private async locate(args: PlanStepArgs, signal: AbortSignal): Promise<Target | null> {
    const { step, planned, current, guard } = args;
    const identified = relocate(step, planned, current);
    const all = planCandidates(current, this.parts.gate.denials);
    if (step.kind !== "press") return this.ground(args, { candidates: all, identified }, signal);
    const offers = pressOffers(all);
    const field = pressField({
      step,
      offers,
      identified,
      justFilled: (c) => guard.history.justFilled(current, c),
    });
    if (field) return { candidate: field, decidedBy: "llm" };
    return this.ground(args, { candidates: offers, identified: undefined }, signal);
  }

  private async ground(
    args: PlanStepArgs,
    on: { candidates: Candidate[]; identified: Candidate | undefined },
    signal: AbortSignal,
  ): Promise<Target | null> {
    const request = {
      step: { ...args.step, candidateId: on.identified?.id ?? null },
      goal: verbatimGoal(this.parts.task),
      candidates: on.candidates,
      history: args.guard.history.recent(),
    };
    try {
      const grounding = await this.parts.grounder.ground(request, signal);
      const candidate = on.candidates.find((c) => c.id === grounding?.candidateId);
      return candidate && grounding ? { candidate, decidedBy: grounding.decidedBy } : null;
    } catch (error) {
      if (signal.aborted) throw error;
      this.parts.logger.warn("grounding failed", { error: String(error) });
      return null;
    }
  }

  private resolve(step: PlanStep, candidate: Candidate): ResolvedAction | null {
    const { kind } = step;
    const { locator } = candidate;
    const target = elementTarget(candidate);
    if (kind === "click" || kind === "press") {
      return { action: { kind, target }, exec: { kind, locator }, usedLlm: false };
    }
    const planned = plannedValue(step, this.parts.variables, this.parts.task);
    if (!planned) return null;
    const action: Action = {
      kind,
      target,
      ...(planned.placeholder === undefined ? {} : { value: planned.placeholder }),
      ...(planned.literal === undefined ? {} : { literal: planned.literal }),
    };
    const exec = { kind, locator, value: planned.value };
    return { action, exec, usedLlm: false, typed: planned.typed };
  }
}

const replan = (why: string): PlanStepResult => ({ kind: "replan", why });
