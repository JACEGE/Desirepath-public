import {
  toGoal,
  type Candidate,
  type GroundRequest,
  type Grounding,
  type Ranker,
  type StepGrounder,
} from "@desirepath/core";
import { silentLogger, type Logger } from "../logger.js";
import { DEFAULT_THRESHOLDS } from "../thresholds.js";
import { matchByName, stillMeant } from "./matchByName.js";

export type CascadeGrounderOptions = {
  /** Asked when names do not settle it; without one such a step is planned again. */
  ranker?: Ranker;
  /** Minimum ranker probability (default {@link DEFAULT_THRESHOLDS}.ranker). */
  threshold?: number;
  logger?: Logger;
};

/**
 * The planned candidate, if it is still there. Ids follow DOM order, so after a page change the
 * same id can be another element: its name must still agree with the planned target.
 */
function planned(req: GroundRequest, offered: readonly Candidate[]): Candidate | undefined {
  const { candidateId: id, kind, target } = req.step;
  if (id === null) return undefined;
  const ids = kind === "press" ? [id, `${id}:enter`] : [id];
  return offered.find((c) => ids.includes(c.id) && stillMeant(c, target));
}

/** Locates a planned step: planned id, then unique name, then the ranker, else null. */
export class CascadeGrounder implements StepGrounder {
  constructor(private readonly options: CascadeGrounderOptions = {}) {}

  async ground(req: GroundRequest, signal: AbortSignal): Promise<Grounding | null> {
    signal.throwIfAborted();
    const { kind } = req.step;
    if (kind === "back" || kind === "open" || kind === "wait") return null;
    const offered = req.candidates.filter((c) => c.actions.includes(kind));
    if (offered.length === 0) return null;
    const match = planned(req, offered) ?? matchByName(offered, req.step.target);
    if (match) return { candidateId: match.id, confidence: 1, decidedBy: "llm" };
    return this.rank(req, offered, signal);
  }

  private async rank(
    req: GroundRequest,
    offered: Candidate[],
    signal: AbortSignal,
  ): Promise<Grounding | null> {
    const { ranker, threshold = DEFAULT_THRESHOLDS.ranker } = this.options;
    if (!ranker) return null;
    try {
      const scores = await ranker.score({
        goal: toGoal(req.step.target),
        task: req.goal,
        candidates: offered,
        history: req.history,
      });
      signal.throwIfAborted();
      const [top] = offered
        .map((c) => ({ candidateId: c.id, confidence: Math.min(1, scores.get(c.id) ?? 0) }))
        .sort((a, b) => b.confidence - a.confidence);
      return top && top.confidence >= threshold ? { ...top, decidedBy: "ranker" } : null;
    } catch (error) {
      signal.throwIfAborted();
      const logger = this.options.logger ?? silentLogger;
      logger.warn("ranker failed while grounding a step", { error: String(error) });
      return null;
    }
  }
}
