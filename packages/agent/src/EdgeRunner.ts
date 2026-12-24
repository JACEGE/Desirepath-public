import type { Action, Candidate, Transition } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import type { ExecStep } from "./Executor.js";
import type { Observation } from "./StateObserver.js";
import type { PageWait } from "./PageWait.js";
import { type StepActor, changesFormState } from "./StepActor.js";
import { ClickGate } from "./ClickGate.js";
import { needsLiveLook } from "./irreversibleGate.js";
import { elementExec, findCandidate, isVisualTarget, placeholderValue } from "./replayTarget.js";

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
  /** The run's irreversible-click gate (shared with the decision loop); denies every risky click when absent. */
  gate?: ClickGate;
  wait: Pick<PageWait, "until">;
  logger: Logger;
};

type Prepared = { exec: ExecStep; candidate?: Candidate } | EdgeRun;

/** Runs one stored edge against the live page: map target, fill placeholder, gate, act. No LLM. */
export class EdgeRunner {
  private readonly gate: ClickGate;

  constructor(private readonly options: EdgeRunnerOptions) {
    this.gate = options.gate ?? new ClickGate({ logger: options.logger });
  }

  async run(
    args: { edge: Transition; observation: Observation },
    signal: AbortSignal,
  ): Promise<EdgeRun> {
    const { action } = args.edge;
    if (action.kind === "wait") return this.wait(action.text, args.observation, signal);
    const prepared = this.prepare({ action }, args.observation);
    if (!("exec" in prepared)) return prepared;
    const { exec, candidate } = prepared;
    if (candidate && !(await this.allowed(args.edge, candidate))) return { kind: "denied" };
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
    const candidate = findCandidate(observation.candidates, action.target);
    if (!candidate) {
      return isVisualTarget(action.target)
        ? { kind: "unresolvable", why: "visual control moved and no live control reads the same" }
        : { kind: "missing" };
    }
    let value: string | undefined;
    if (action.kind === "fill" || action.kind === "select") {
      value = action.literal ?? placeholderValue(action.value, this.options.variables);
      if (value === undefined) {
        return { kind: "unresolvable", why: `no variable for ${action.value ?? "fill value"}` };
      }
    }
    return { exec: elementExec(action, candidate, value), candidate };
  }

  private async allowed(edge: Transition, candidate: Candidate): Promise<boolean> {
    const verdict = await this.gate.check({ action: edge.action, candidate, phase: "replay" });
    return verdict === "ok";
  }
}
