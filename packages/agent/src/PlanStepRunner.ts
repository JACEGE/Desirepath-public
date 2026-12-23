import type {
  Action,
  Candidate,
  DecidedBy,
  Goal,
  HistoryEntry,
  PlanStep,
  StepGrounder,
} from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import { type ResolvedAction, elementIdOf, elementTarget } from "./ActionResolver.js";
import { type ActParts, actAndRecord } from "./actAndRecord.js";
import type { ClickGate } from "./ClickGate.js";
import type { LoopGuard } from "./LoopGuard.js";
import { waitForChange } from "./pageChange.js";
import { goBack } from "./planBack.js";
import { planCandidates, pressField, pressOffers, relocate } from "./planTarget.js";
import { plannedValue } from "./planValue.js";
import type { RunHistory } from "./RunHistory.js";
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
  /** The run already did something, so there is a page to go back to. */
  acted: boolean;
};

type ElementStep = PlanStep & { kind: HistoryEntry["kind"] };

const onElement = (step: PlanStep): step is ElementStep => step.kind !== "back";

export type PlanStepResult =
  /** `follow` = the plan still fits: go on with its next step. */
  | { kind: "acted"; observation: Observation; progress: boolean; follow: boolean }
  /** The page is not as planned (or the step does not work): ask the planner again. */
  | { kind: "replan"; why: string; observation?: Observation }
  | { kind: "denied" };

type Target = { candidate: Candidate; decidedBy: DecidedBy };

/** How often a page that keeps changing is searched for a step's element. */
const MAX_SEARCHES = 3;

/** One planned step: locate, resolve the value, gate, act, observe, record. */
export class PlanStepRunner {
  constructor(private readonly parts: PlanStepParts) {}

  async run(args: PlanStepArgs, signal: AbortSignal): Promise<PlanStepResult> {
    const { step } = args;
    if (!onElement(step)) return this.back(args, signal);
    const { current, target } = await this.search(args, step, signal);
    const here = { ...args, current };
    if (!target) {
      const sought = { role: "element", name: step.target, locator: "" };
      return this.refuse(here, { kind: step.kind, candidate: sought }, "is not on the page");
    }
    return this.act(here, step, target, signal);
  }

  /** Locates the element; a page that is still loading is looked at again before giving up. */
  private async search(
    args: PlanStepArgs,
    step: ElementStep,
    signal: AbortSignal,
  ): Promise<{ current: Observation; target: Target | null }> {
    let { current } = args;
    for (let search = 1; ; search++) {
      const target = await this.locate({ ...args, current }, step, signal);
      if (target || search === MAX_SEARCHES) return { current, target };
      const changed = await waitForChange(this.parts.observer, current, signal);
      if (!changed) return { current, target };
      current = changed;
    }
  }

  private async act(
    args: PlanStepArgs,
    step: ElementStep,
    { candidate, decidedBy }: Target,
    signal: AbortSignal,
  ): Promise<PlanStepResult> {
    const { current, guard } = args;
    const resolved = this.resolve(step, candidate);
    const entry = { kind: step.kind, candidate, resolved: resolved ?? undefined };
    if (guard.isBlocked(current, candidate)) {
      return this.refuse(args, entry, "had no effect on this page before");
    }
    if (!resolved) return this.refuse(args, entry, "has no usable value");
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
      },
      signal,
    );
    if (!acted.ok) {
      // The error text may quote the typed value, so it is not passed on.
      guard.block(current, candidate);
      return this.refuse(args, entry, "failed");
    }
    // Typing the same value again changes nothing visible; the next step may still need it.
    const follow = acted.progress || step.kind === "fill" || step.kind === "select";
    if (!follow) guard.block(current, candidate);
    return { kind: "acted", observation: acted.to, progress: acted.progress, follow };
  }

  private async back(args: PlanStepArgs, signal: AbortSignal): Promise<PlanStepResult> {
    if (!args.acted) return replan("there is no page of this run to go back to");
    const { goal, current: from, guard, stepNo } = args;
    const step = { goal, from, stepNo, history: guard.history, trace: this.parts.trace };
    const moved = await goBack(this.parts, step, signal);
    if (!moved) return replan("going back failed");
    const { to, progress } = moved;
    return { kind: "acted", observation: to, progress, follow: progress };
  }

  private refuse(
    args: PlanStepArgs,
    entry: Parameters<RunHistory["fail"]>[0],
    why: string,
  ): PlanStepResult {
    args.guard.history.fail(entry);
    return { ...replan(`"${args.step.target}" ${why}`), observation: args.current };
  }

  private async locate(
    args: PlanStepArgs,
    step: ElementStep,
    signal: AbortSignal,
  ): Promise<Target | null> {
    const { planned, current, guard } = args;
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

  private resolve(step: ElementStep, candidate: Candidate): ResolvedAction | null {
    const { kind } = step;
    const { locator } = candidate;
    const target = elementTarget(candidate);
    const elementId = elementIdOf(candidate);
    if (kind === "click" || kind === "press") {
      return { action: { kind, target }, exec: { kind, locator, elementId }, usedLlm: false };
    }
    const planned = plannedValue(step, this.parts.variables, this.parts.task);
    if (!planned) return null;
    const action: Action = {
      kind,
      target,
      ...(planned.placeholder === undefined ? {} : { value: planned.placeholder }),
      ...(planned.literal === undefined ? {} : { literal: planned.literal }),
    };
    const exec = { kind, locator, elementId, value: planned.value };
    return { action, exec, usedLlm: false, typed: planned.typed };
  }
}

const replan = (why: string) => ({ kind: "replan" as const, why });
