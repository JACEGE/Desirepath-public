import type { Candidate, Transition } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import type { ExecStep } from "./Executor.js";
import type { Observation } from "./StateObserver.js";
import type { StepActor } from "./StepActor.js";
import { type ConfirmFn, irreversibleReason, isConfirmed } from "./irreversible.js";
import { elementExec, findCandidate, placeholderValue } from "./replayTarget.js";

export type EdgeRun =
  | { kind: "done"; durationMs: number }
  | { kind: "missing" }
  | { kind: "failed"; error: string }
  | { kind: "unresolvable"; why: string }
  | { kind: "denied" };

export type EdgeRunnerOptions = {
  actor: Pick<StepActor, "act">;
  variables: Readonly<Record<string, string>>;
  confirm?: ConfirmFn;
  logger: Logger;
};

type Prepared = { exec: ExecStep; candidate?: Candidate } | EdgeRun;

/** Runs one stored edge against the live page: map target, fill placeholder, gate, act. No LLM. */
export class EdgeRunner {
  constructor(private readonly options: EdgeRunnerOptions) {}

  async run(
    args: { edge: Transition; observation: Observation },
    signal: AbortSignal,
  ): Promise<EdgeRun> {
    const prepared = this.prepare(args.edge, args.observation);
    if (!("exec" in prepared)) return prepared;
    const { exec, candidate } = prepared;
    if (candidate && !(await this.allowed(args.edge, candidate))) return { kind: "denied" };
    const outcome = await this.options.actor.act({ exec, role: candidate?.role ?? "" }, signal);
    return outcome.ok
      ? { kind: "done", durationMs: outcome.durationMs }
      : { kind: "failed", error: outcome.error };
  }

  private prepare(edge: Transition, observation: Observation): Prepared {
    const { action } = edge;
    if (action.kind === "goto") return { exec: { kind: "goto", url: action.url } };
    if (action.kind === "back") return { exec: { kind: "back" } };
    const candidate = findCandidate(observation.candidates, action.target);
    if (!candidate) return { kind: "missing" };
    let value: string | undefined;
    if (action.kind !== "click") {
      value = placeholderValue(action.value, this.options.variables);
      if (value === undefined) {
        return { kind: "unresolvable", why: `no variable for ${action.value ?? "fill value"}` };
      }
    }
    return { exec: elementExec(action, candidate, value), candidate };
  }

  private async allowed(edge: Transition, candidate: Candidate): Promise<boolean> {
    if (edge.action.kind !== "click") return true;
    const why = irreversibleReason(candidate);
    if (why === undefined) return true;
    const ok = await isConfirmed(edge.action, this.options.confirm);
    this.options.logger.warn(`irreversible replay step "${why}" ${ok ? "confirmed" : "denied"}`, {
      candidate: candidate.name,
    });
    return ok;
  }
}
