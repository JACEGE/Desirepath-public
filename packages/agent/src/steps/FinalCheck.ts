import type { Action, Candidate, PlanRequest } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import type { ClaimCheck } from "../done/ClaimCheck.js";
import { isFinal } from "../irreversibleGate.js";
import type { RunHistory } from "../RunHistory.js";
import type { Observation } from "../StateObserver.js";
import type { Contradictions } from "./Contradictions.js";

/** Final steps held back in one plan phase before the run ends as not finished. */
const MAX_HELD = 3;

export type FinalStep = {
  action: Action;
  candidate: Candidate;
  now: Observation;
  history: Pick<RunHistory, "all">;
};

/**
 * Holds back a step that cannot be undone while what was done contradicts the task. Costs nothing in a
 * run nothing was ever said against; otherwise all parts are checked again on the page as it is, so that
 * neither a corrected mistake nor a mistaken answer from before counts.
 */
export class FinalCheck {
  private held = 0;
  private last = false;
  private fresh = false;

  constructor(private readonly parts: { contradictions: Contradictions; logger: Logger }) {}

  /** What the planner is told; `done` = steps done by now. */
  asks(done: number): Pick<PlanRequest, "contradicted"> {
    const { contradictions } = this.parts;
    const { parts } = contradictions;
    if (parts.length === 0) return {};
    return { contradicted: { parts, stepsSince: contradictions.stepsSince(done) } };
  }

  /** Tells once that a step was held back; `end` = why the run is over, as the planner does not get it right. */
  takeHold(): { end?: string } | undefined {
    if (!this.fresh) return undefined;
    this.fresh = false;
    if (this.held < MAX_HELD) return {};
    return {
      end: `not finished, the last step was held back: ${this.parts.contradictions.reason}`,
    };
  }

  async allows(
    step: FinalStep,
    claim: Pick<ClaimCheck, "contradicted">,
    signal: AbortSignal,
  ): Promise<boolean> {
    const { contradictions, logger } = this.parts;
    const again = this.last;
    this.last = false;
    if (!isFinal(step.action, step.candidate) || !contradictions.everRaised) return true;
    const known = await claim.contradicted(step.now, step.history.all(), signal);
    // Nobody can check the parts: what the planner kept after thinking about it is done.
    const kept = !known && again && contradictions.parts.length === 0;
    if (known?.length === 0 || kept) contradictions.settle();
    const why = contradictions.reason;
    if (why === undefined) return true;
    this.last = true;
    this.fresh = true;
    this.held += 1;
    logger.warn("final step held back", { step: step.candidate.name, why });
    return false;
  }
}
