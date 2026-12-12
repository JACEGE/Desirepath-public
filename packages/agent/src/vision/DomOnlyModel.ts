import type { DecisionModel, DecisionRequest, DecisionResult } from "@desirepath/core";

/**
 * Rungs 2 and 3 reason about DOM names; vision candidates (no names) are left to rung 4. This hides
 * them, and answers "none" without a model call when the page has no DOM candidates at all.
 */
export class DomOnlyModel implements DecisionModel {
  constructor(private readonly inner: DecisionModel) {}

  decide(req: DecisionRequest, signal: AbortSignal): Promise<DecisionResult> {
    const candidates = req.candidates.filter((c) => c.source === "dom");
    if (candidates.length === 0) {
      return Promise.resolve({ kind: "none", reason: "no DOM candidates" });
    }
    return this.inner.decide({ ...req, candidates }, signal);
  }
}
