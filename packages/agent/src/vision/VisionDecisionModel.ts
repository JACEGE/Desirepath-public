import type { DecisionModel, DecisionRequest, DecisionResult } from "@desirepath/core";
import type { VisionFrame, VisionSession } from "./VisionSession.js";

/**
 * Rung 4: set-of-marks. Uses the frame the observer already captured (DOM-less page) or takes a
 * fresh one (DOM candidates existed but rungs 2-3 gave none), then lets a multimodal model pick a
 * mark. `inner` is an LlmDecisionModel that sends `req.screenshot`; the chosen candidate travels in
 * the result because it is not part of the DOM candidate list.
 */
export class VisionDecisionModel implements DecisionModel {
  constructor(
    private readonly session: VisionSession,
    private readonly inner: DecisionModel,
  ) {}

  async decide(req: DecisionRequest, signal: AbortSignal): Promise<DecisionResult> {
    const frame = await this.frameFor(req, signal);
    if (!frame) return { kind: "none", reason: "vision unavailable" };
    const open = new Set(req.candidates.map((c) => c.id));
    const fromVision = req.candidates.some((c) => c.source === "vision");
    // Marks keep their numbers; blocked candidates of the same frame stay out of the list.
    const candidates = fromVision
      ? frame.candidates.filter((c) => open.has(c.id))
      : frame.candidates;
    const result = await this.inner.decide(
      { ...req, candidates, screenshot: frame.screenshot },
      signal,
    );
    if (result.kind === "none") return result;
    const candidate = candidates.find((c) => c.id === result.candidateId);
    return candidate ? { ...result, candidate } : result;
  }

  private async frameFor(
    req: DecisionRequest,
    signal: AbortSignal,
  ): Promise<VisionFrame | undefined> {
    const cached = this.session.cached();
    if (cached && req.candidates.some((c) => c.source === "vision")) return cached;
    return this.session.recapture(signal);
  }
}
