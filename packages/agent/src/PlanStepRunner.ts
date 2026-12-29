import type { Action, Candidate, Goal, HistoryEntry, PlanStep } from "@desirepath/core";
import { type ResolvedAction, elementIdOf, elementTarget } from "./ActionResolver.js";
import { type ActParts, actAndRecord } from "./actAndRecord.js";
import type { ClickGate } from "./ClickGate.js";
import type { LoopGuard } from "./LoopGuard.js";
import type { PageWait } from "./PageWait.js";
import { waitForPage } from "./planWaitStep.js";
import { type Moved, goBack, openAddress } from "./planBrowserStep.js";
import type { ElementStep, PlanStepLocator, Search, Target } from "./PlanStepLocator.js";
import { plannedValue, unknownVariable } from "./planValue.js";
import type { RunHistory } from "./RunHistory.js";
import type { Observation, StateObserver } from "./StateObserver.js";
import type { TraceRecorder } from "./TraceRecorder.js";
import { textOf } from "./vision/visibleText.js";

export type PlanStepParts = Omit<ActParts, "observer"> & {
  observer: Pick<StateObserver, "observe" | "enrich" | "linkOrigins">;
  locator: Pick<PlanStepLocator, "find">;
  gate: ClickGate;
  wait: Pick<PageWait, "untilPlanned">;
  trace: TraceRecorder;
  variables: Readonly<Record<string, string>>;
  /** The goal as the user wrote it. */
  task: string;
};

export type PlanStepArgs = {
  goal: Goal;
  step: PlanStep;
  /** The observation the plan was made on, and the current one. */
  planned: Observation;
  current: Observation;
  guard: LoopGuard;
  stepNo: number;
  /** The step's element is not there yet: the time spent looking again can be used. */
  onMissing?: Search["onMissing"];
  /** The step is about to be done. */
  onActing: (step: Acting) => void;
  /** Asked once the step's element is found, before anything is done to it; false = plan again. */
  allows: (found: { action: Action; candidate: Candidate; now: Observation }) => Promise<boolean>;
};

export type Acting = {
  from: Observation;
  candidate: Candidate;
  resolved: ResolvedAction;
  label?: string;
};

const MISSING = "is not on the page";

const onElement = (step: PlanStep): step is ElementStep =>
  step.kind !== "back" && step.kind !== "open" && step.kind !== "wait";

/**
 * The page is not as planned (or the step does not work): ask the planner again. `slip` = the plan was
 * written wrong, and saying so is enough; `free` = it was only a short wait for a guess.
 */
type Replan = {
  kind: "replan";
  why: string;
  observation?: Observation;
  slip?: boolean;
  free?: boolean;
};

export type PlanStepResult =
  /** `follow` = the plan still fits: go on with its next step. */
  | {
      kind: "acted";
      observation: Observation;
      progress: boolean;
      follow: boolean;
      /** What was acted on, and the page it was on. */
      on?: { candidate: Candidate; from: Observation };
    }
  | Replan
  /** Not done, because the plan does not seem to fit the task. */
  | { kind: "objected"; observation: Observation }
  | { kind: "denied" };

/** Why the plan cannot go on after this step, if it cannot. */
export function failureOf(
  result: Exclude<PlanStepResult, { kind: "denied" | "objected" }>,
): string | undefined {
  if (result.kind === "replan") return result.why;
  return result.follow ? undefined : "had no visible effect";
}

/** A step that is about to be given up, for the plan made meanwhile. */
export function missingEntry(step: ElementStep, why = MISSING): HistoryEntry {
  return { kind: step.kind, role: "element", name: step.target, outcome: "failed", why };
}

/** One planned step: locate, resolve the value, gate, act, observe, record. */
export class PlanStepRunner {
  constructor(private readonly parts: PlanStepParts) {}

  async run(args: PlanStepArgs, signal: AbortSignal): Promise<PlanStepResult> {
    const { step } = args;
    if (!onElement(step)) return this.browser(args, signal);
    const slip = unknownVariable(step, this.parts.variables);
    if (slip !== undefined) return { ...this.refuse(args, sought(step), slip), slip: true };
    const { planned, guard, onMissing } = args;
    const search = { step, planned, current: args.current, guard, onMissing };
    const { current, target, why } = await this.parts.locator.find(search, signal);
    const here = { ...args, current };
    if (!target) return this.refuse(here, sought(step), why ?? MISSING);
    return this.act(here, step, target, signal);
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
    if (!(await args.allows({ action, candidate, now: current }))) {
      return { kind: "objected", observation: current };
    }
    const verdict = await this.parts.gate.check({ action, candidate, phase: "step" });
    if (verdict !== "ok") return { kind: "denied" };
    const acting: Acting = { from: current, candidate, resolved, ...labelOf(candidate) };
    args.onActing(acting);
    const acted = await actAndRecord(
      this.partsFor(candidate),
      {
        ...acting,
        goal: args.goal,
        decidedBy,
        history: guard.history,
        trace: this.parts.trace,
        stepNo: args.stepNo,
      },
      signal,
    );
    if (!acted.ok) {
      return this.failed(args, entry, acted.why, signal);
    }
    // Typing the same value again changes nothing visible; the next step may still need it.
    const follow = acted.progress || step.kind === "fill" || step.kind === "select";
    if (!follow && !acted.busy) guard.block(current, candidate);
    const { to, progress } = acted;
    return { kind: "acted", observation: to, progress, follow, on: { candidate, from: current } };
  }

  private async failed(
    args: PlanStepArgs,
    entry: {
      kind: ElementStep["kind"];
      candidate: Candidate;
      resolved: ResolvedAction | undefined;
    },
    why: string | undefined,
    signal: AbortSignal,
  ): Promise<PlanStepResult> {
    // A step whose cause is known works once that is dealt with, on a page that looks the same.
    if (why === undefined) args.guard.block(args.current, entry.candidate);
    // What came in the way is new on the page, and the next plan has to see it.
    const current = await this.parts.observer.observe(signal);
    // The error itself may quote the typed value, so it is not passed on.
    return this.refuse({ ...args, current }, entry, why ?? "failed");
  }

  /** The effect of a click on pixels only shows in pixels. */
  private partsFor(candidate: Candidate): ActParts {
    if (candidate.source !== "vision") return this.parts;
    const { observer } = this.parts;
    const observe = async (signal: AbortSignal) =>
      observer.enrich(await observer.observe(signal), signal);
    return { ...this.parts, observer: { observe } };
  }

  private async browser(args: PlanStepArgs, signal: AbortSignal): Promise<PlanStepResult> {
    const { goal, current: from, guard, stepNo } = args;
    const step = { goal, from, stepNo, history: guard.history, trace: this.parts.trace };
    const { kind, text } = args.step;
    let moved: Moved;
    if (kind === "wait") {
      moved = await waitForPage(this.parts, { ...step, text }, signal);
    } else if (kind === "open") {
      moved = await openAddress(this.parts, { ...step, address: args.step.target }, signal);
    } else {
      moved = await goBack(this.parts, step, signal);
    }
    const { to, progress, why, slip, free } = moved;
    // Something else came than was waited for: a new page to plan on.
    if (why !== undefined && progress) {
      return { kind: "acted", observation: to, progress, follow: false };
    }
    if (why !== undefined) {
      return {
        ...replan(`"${args.step.target}": ${why}`),
        observation: to,
        slip: slip === true,
        free: free === true,
      };
    }
    return { kind: "acted", observation: to, progress, follow: progress || kind === "wait" };
  }

  private refuse(
    args: PlanStepArgs,
    entry: Parameters<RunHistory["fail"]>[0],
    why: string,
  ): Replan {
    args.guard.history.fail(entry, why === "failed" ? undefined : why);
    return { ...replan(`"${args.step.target}" ${why}`), observation: args.current };
  }

  private resolve(step: ElementStep, candidate: Candidate): ResolvedAction | null {
    const { kind } = step;
    const { locator } = candidate;
    const target = elementTarget(candidate);
    const elementId = elementIdOf(candidate);
    if (kind === "click" || kind === "press") {
      return { action: { kind, target }, exec: { kind, locator, elementId }, usedLlm: false };
    }
    const { variables, task } = this.parts;
    const planned = plannedValue(step, variables, task);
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

/** History entry of a step without an element. */
const sought = ({ kind, target }: ElementStep): Parameters<RunHistory["fail"]>[0] => ({
  kind,
  candidate: { role: "element", name: target, locator: "" },
});

const replan = (why: string): Replan => ({ kind: "replan", why });

/** What was read off the picture, for the history. */
const labelOf = (candidate: Candidate): { label?: string } =>
  candidate.source === "vision" ? { label: textOf(candidate) } : {};
