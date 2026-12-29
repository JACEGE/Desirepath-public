import type { Action, Candidate, Transition } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import type { ExecStep } from "./Executor.js";
import type { Observation } from "./StateObserver.js";
import type { PageWait } from "./PageWait.js";
import { type StepActor, changesFormState } from "./StepActor.js";
import { ClickGate } from "./ClickGate.js";
import { needsLiveLook } from "./irreversibleGate.js";
import { elementExec, findKnown, isVisualTarget, placeholderValue } from "./replayTarget.js";
import type { FitsTask } from "./steps/doubtfulStep.js";
import { textOrigin } from "./textOrigin.js";

export type EdgeRun =
  /** `effect` = it sent or stored something, whatever the page shows. */
  | { kind: "done"; durationMs: number; effect: boolean }
  | { kind: "missing" }
  | { kind: "failed"; error: string }
  | { kind: "unresolvable"; why: string }
  | { kind: "denied" };

export type EdgeRunnerOptions = {
  actor: Pick<StepActor, "act" | "answer">;
  variables: Readonly<Record<string, string>>;
  /** What a repeat is asked to do; absent = every text was typed in this very run. */
  task?: string;
  /** The run's irreversible-click gate (shared with the decision loop); denies every risky click when absent. */
  gate?: ClickGate;
  fitsTask?: FitsTask;
  wait: Pick<PageWait, "until">;
  logger: Logger;
};

type Prepared = { exec: ExecStep; candidate?: Candidate; sure?: boolean } | EdgeRun;

type EdgeStep = { edge: Transition; observation: Observation; done?: readonly Transition[] };

const IN_DOUBT = "the learned step does not surely do what the task asks on this page";

/** Runs one stored edge against the live page: map target, fill placeholder, gate, act. */
export class EdgeRunner {
  private readonly gate: ClickGate;
  private pathCompared = false;

  constructor(private readonly options: EdgeRunnerOptions) {
    this.gate = options.gate ?? new ClickGate({ logger: options.logger });
  }

  async run(step: EdgeStep, signal: AbortSignal): Promise<EdgeRun> {
    const { action } = step.edge;
    if (action.kind === "wait") return this.wait(action.text, step.observation, signal);
    const prepared = this.prepare({ action }, step.observation);
    if (!("exec" in prepared)) return prepared;
    const { exec, candidate } = prepared;
    if (!(await this.isKnown(step, prepared, signal))) {
      return { kind: "unresolvable", why: IN_DOUBT };
    }
    if (candidate && !(await this.allowed(step.edge, candidate))) return { kind: "denied" };
    const role = candidate?.role ?? "";
    const outcome = await this.options.actor.act({ exec, role }, signal);
    if (!outcome.ok) return { kind: "failed", error: outcome.error };
    // For inputs the flag is always set, so it does not tell whether anything happened.
    const effect = outcome.sideEffect && !changesFormState(exec, role);
    return { kind: "done", durationMs: outcome.durationMs, effect };
  }

  private async wait(
    text: string | undefined,
    from: Observation,
    signal: AbortSignal,
  ): Promise<EdgeRun> {
    const {
      came,
      why = "it did not come",
      durationMs,
    } = await this.options.wait.until(text, from, signal);
    return came ? { kind: "done", durationMs, effect: false } : { kind: "failed", error: why };
  }

  /** See StepActor.answer. */
  answer(signal: AbortSignal): Promise<"none" | "came" | "late"> {
    return this.options.actor.answer(signal);
  }

  private prepare(
    { action }: { action: Exclude<Action, { kind: "wait" }> },
    observation: Observation,
  ): Prepared {
    if (action.kind === "goto") return { exec: { kind: "goto", url: action.url } };
    if (action.kind === "back") return { exec: { kind: "back" } };
    const live = needsLiveLook(action);
    if (live) return { kind: "unresolvable", why: live };
    const known = findKnown(observation.candidates, action.target);
    if (!known) {
      return isVisualTarget(action.target)
        ? { kind: "unresolvable", why: "visual control moved and no live control reads the same" }
        : { kind: "missing" };
    }
    if ("why" in known) return { kind: "unresolvable", why: known.why };
    const { candidate, sure } = known;
    let value: string | undefined;
    if (action.kind === "fill" || action.kind === "select") {
      value = action.literal ?? placeholderValue(action.value, this.options.variables);
      if (value === undefined) {
        return { kind: "unresolvable", why: `no variable for ${action.value ?? "fill value"}` };
      }
    }
    return { exec: elementExec(action, candidate, value), candidate, sure };
  }

  private async isKnown(
    { edge: { action }, observation, done = [] }: EdgeStep,
    { candidate, sure }: { candidate?: Candidate; sure?: boolean },
    signal: AbortSignal,
  ): Promise<boolean> {
    if (!candidate || !("target" in action)) return true;
    const onPath = this.isOnPath(action.pathHash, observation);
    if (sure && onPath && this.isFromTask(action)) return true;
    const { fitsTask } = this.options;
    return (await fitsTask?.({ action, candidate, observation, done }, signal)) ?? false;
  }

  /** The words the planner chose fitted the page as it was then. */
  private isFromTask({ kind, literal }: { kind: string; literal?: string }): boolean {
    const { task } = this.options;
    if (task === undefined || literal === undefined || kind === "press" || kind === "click") {
      return true;
    }
    return textOrigin(literal, task) === "task";
  }

  private isOnPath(learned: string | undefined, { pathHash }: Observation): boolean {
    if (learned === undefined || this.pathCompared) return true;
    this.pathCompared = true;
    return learned === pathHash;
  }

  private async allowed(edge: Transition, candidate: Candidate): Promise<boolean> {
    const verdict = await this.gate.check({ action: edge.action, candidate, phase: "replay" });
    return verdict === "ok";
  }
}
