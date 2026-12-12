import type { DecisionModel, DecisionRequest, DecisionResult, Ranker } from "@desirepath/core";

/**
 * Adapts a Ranker to a DecisionModel: argmax, confidence = top probability. The cascade applies
 * the threshold. If the ranker's map sums to <= 1 and the missing mass (the none option) exceeds
 * the top probability, "none" is the winner.
 */
export class RankerDecisionModel implements DecisionModel {
  constructor(private readonly ranker: Ranker) {}

  async decide(req: DecisionRequest, signal: AbortSignal): Promise<DecisionResult> {
    if (req.candidates.length === 0) return { kind: "none", reason: "no candidates" };
    signal.throwIfAborted();
    const scores = await this.ranker.score({
      goal: req.goal,
      candidates: req.candidates,
      history: req.history,
    });
    let topId: string | undefined;
    let top = -1;
    let sum = 0;
    for (const [id, p] of scores) {
      sum += p;
      if (p > top) {
        top = p;
        topId = id;
      }
    }
    if (topId === undefined) return { kind: "none", reason: "ranker scored no candidates" };
    if (sum <= 1 && 1 - sum > top)
      return { kind: "none", reason: "ranker prefers none of the candidates" };
    return {
      kind: "choice",
      candidateId: topId,
      confidence: Math.min(1, top),
      decidedBy: "ranker",
    };
  }
}
