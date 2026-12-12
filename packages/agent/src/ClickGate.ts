import type { Action, Candidate } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import { DenialLog } from "./DenialLog.js";
import { type ConfirmFn, isConfirmed } from "./irreversible.js";
import { clickRisk } from "./irreversibleGate.js";

/** How the gate ruled: run it, denied now, or denied before in this run (not asked again). */
export type Verdict = "ok" | "denied" | "repeat";

export type ClickGateOptions = {
  /** Asked before an irreversible click; absent = every such click is denied. */
  confirm?: ConfirmFn;
  logger: Logger;
};

/**
 * The one irreversible-action gate of a run, shared by the decision loop, replay and recovery
 * routes: asks `confirm` before a risky click (see `clickRisk`) and logs the outcome. What was
 * denied stays denied for the whole run, by meaning (DenialLog), so the same control drawn
 * elsewhere on the next frame is not asked about again.
 */
export class ClickGate {
  readonly denials = new DenialLog();

  constructor(private readonly options: ClickGateOptions) {}

  async check(args: {
    action: Action;
    candidate: Candidate;
    phase: "step" | "replay";
  }): Promise<Verdict> {
    const { action, candidate, phase } = args;
    const why = clickRisk(action, candidate);
    if (why === undefined) return "ok";
    const earlier = this.denials.denied(action, candidate);
    const ok = !earlier && (await isConfirmed(action, this.options.confirm));
    if (!ok && !earlier) this.denials.remember(action, candidate);
    const verdict: Verdict = ok ? "ok" : earlier ? "repeat" : "denied";
    const said = { ok: "confirmed", denied: "denied", repeat: "denied earlier in this run" };
    const what = action.kind === "press" ? "Enter" : "click";
    this.options.logger.warn(`irreversible ${phase} ${what} "${why}" ${said[verdict]}`, {
      candidate: candidate.name,
    });
    return verdict;
  }

  /** The reason of a failed run, naming the irreversible action that was denied (if any). */
  explain(reason: string): string {
    const denied = this.denials.summary();
    return denied === undefined ? reason : `${reason}; ${denied}`;
  }
}
