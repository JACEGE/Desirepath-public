import type { ElementHandle, Page } from "playwright";
import type { Candidate, ScriptAct, ScriptText } from "@desirepath/core";
import { type ActParts, type GatedStep, actAndRecord } from "../actAndRecord.js";
import type { ClickGate } from "../ClickGate.js";
import { observeEffect } from "../effect.js";
import { visiblyChanged } from "../pageChange.js";
import type { Observation } from "../StateObserver.js";
import type { StepActor } from "../StepActor.js";
import { toTransition } from "../toTransition.js";
import { type Judged, isAlready, lookAtElement } from "./lookAtElement.js";
import { ScriptError } from "./ScriptError.js";
import { isReplayable, kindOf, resolvedAction } from "./scriptAction.js";
import { type ElementKind, passesGate, unlisted } from "./scriptGate.js";
import { type Hands, carryOut, refuseHiddenEnter } from "./scriptHands.js";
import type { ValueMask } from "./ValueMask.js";

export type ScriptStepParts = Omit<ActParts, "actor"> & {
  page: Page;
  actor: Pick<StepActor, "perform" | "answer">;
  gate: ClickGate;
  variables: Readonly<Record<string, string>>;
  mask: ValueMask;
  secrets: Hands["secrets"];
  /** The goal as the user wrote it. */
  task: string;
  /** Time a line may take to find its element, and again to act on it. */
  lineMs: number;
};

export type ScriptStepArgs = Pick<GatedStep, "goal" | "history" | "trace" | "stepNo"> & {
  call: ScriptAct;
  element: ElementHandle;
};

export type ScriptStepResult = { to: Observation; progress: boolean } | "denied" | "nothing to do";

const FORM_CALLS = new Set<ScriptAct["do"]>([
  "check",
  "uncheck",
  "fill",
  "type",
  "select",
  "press",
]);

/** One acting line of a script on an element already found: judge, gate, act, observe, record. */
export class ScriptStep {
  constructor(private readonly parts: ScriptStepParts) {}

  async run(args: ScriptStepArgs, signal: AbortSignal): Promise<ScriptStepResult> {
    const { call, element } = args;
    if (await isAlready(call, element)) return "nothing to do";
    const judged = await lookAtElement(this.parts, call, element, signal);
    const { candidate, seen } = judged;
    const kind = kindOf(call, candidate);
    const { gate, mask } = this.parts;
    if (kind && !(await passesGate({ gate, kind, candidate, seen, mask }))) return "denied";
    if (kind && candidate && isReplayable(call, kind, { candidate, seen, mask })) {
      return this.record(args, { ...judged, candidate }, kind, signal);
    }
    return this.actOnly(args, judged, kind, signal);
  }

  private act(args: ScriptStepArgs, judged: Judged, signal: AbortSignal) {
    const { call, element } = args;
    const { seen, frame } = judged;
    const value = "value" in call ? this.valueOf(call.value) : "";
    refuseHiddenEnter(call, value);
    const { lineMs: timeoutMs, secrets } = this.parts;
    const hands = { call, value, seen, timeoutMs, secrets };
    const work = () => carryOut(element, hands, signal);
    const formState = FORM_CALLS.has(call.do);
    return this.parts.actor.perform({ work, frame, formState }, signal);
  }

  private async record(
    args: ScriptStepArgs,
    judged: Judged & { candidate: Candidate },
    kind: ElementKind,
    signal: AbortSignal,
  ): Promise<ScriptStepResult> {
    const { goal, history, trace, stepNo } = args;
    const { from, candidate } = judged;
    const resolved = resolvedAction(args.call, candidate, kind, this.parts);
    const step = {
      goal,
      from,
      candidate,
      resolved,
      decidedBy: "llm",
      history,
      trace,
      stepNo,
    } as const;
    const actor = {
      act: () => this.act(args, judged, signal),
      answer: (s: AbortSignal) => this.parts.actor.answer(s),
    };
    const acted = await actAndRecord({ ...this.parts, actor }, step, signal);
    if (!acted.ok) throw new ScriptError(acted.error);
    return acted;
  }

  /** A step the graph cannot hold: it works now, but the run will not be replayed. */
  private async actOnly(
    args: ScriptStepArgs,
    judged: Judged,
    kind: ElementKind | undefined,
    signal: AbortSignal,
  ): Promise<ScriptStepResult> {
    const { goal, call, history, trace, stepNo } = args;
    const { from } = judged;
    const outcome = await this.act(args, judged, signal);
    if (!outcome.ok) throw new ScriptError(outcome.error);
    const effect = { from, kind: kind ?? "press", busy: false } as const;
    const { to } = await observeEffect(this.parts, effect, signal);
    const progress = visiblyChanged(from, to);
    const control = this.shown(judged);
    const { role, name } = control;
    const what = call.do === "press" ? `press ${call.key} on` : call.do;
    history.browser(`${what} ${role} "${name}"`, progress ? "state changed" : "no visible change");
    await this.parts.dataset.capture(stepNo);
    // Pointing changes nothing by itself: what it reveals is a state of its own.
    if (call.do !== "hover") {
      const resolved = resolvedAction(call, control, kind ?? "press", this.parts);
      trace.skip(toTransition({ goal, from, to, resolved, outcome, decidedBy: "llm" }));
    }
    return { to, progress };
  }

  /** The control as history may name it. */
  private shown({ candidate, seen }: Judged): Candidate {
    const { role, name } = candidate ?? seen.controls[0] ?? { role: seen.tag, name: "" };
    return unlisted({ role, name: this.parts.mask.text(name) });
  }

  /** The real text: a variable's value is only looked up here, right before it is used. */
  valueOf(text: ScriptText): string {
    if ("text" in text) return text.text;
    const value = this.parts.variables[text.variable];
    if (value === undefined) throw new ScriptError(`there is no variable $${text.variable}`);
    return value;
  }
}
