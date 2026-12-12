import type { Candidate, DecisionModel, DecisionRequest, DecisionResult } from "@desirepath/core";
import type { VisionFrame, VisionSession } from "./VisionSession.js";

/** At most this many boxes are marked and listed (same cap as LlmDecisionModel's default). */
const MAX_MARKS = 100;

/**
 * Rung 4: set-of-marks. Uses the frame the observer already captured (DOM-less page) or takes a
 * fresh one (DOM candidates existed but rungs 2-3 gave none), then lets a multimodal model pick a
 * mark. `inner` is an LlmDecisionModel that sends `req.screenshot`; the chosen candidate travels in
 * the result because it is not part of the DOM candidate list.
 *
 * The image and the accepted answers must agree: candidates the loop guard withheld (blocked, no
 * effect) or the cap cut are NOT drawn. When the offered set differs from the frame's, the marks
 * are redrawn on the same pixels and renumbered 1..n over exactly what is offered.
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
    const wanted = fromVision ? frame.candidates.filter((c) => open.has(c.id)) : frame.candidates;
    const candidates = wanted.slice(0, MAX_MARKS);
    const screenshot = await this.screenshotFor(frame, candidates);
    const result = await this.inner.decide({ ...req, candidates, screenshot }, signal);
    if (result.kind === "none") return result;
    const candidate = candidates.find((c) => c.id === result.candidateId);
    return candidate ? { ...result, candidate } : result;
  }

  private screenshotFor(frame: VisionFrame, shown: readonly Candidate[]) {
    const same = shown.length === frame.candidates.length;
    return same ? frame.screenshot : this.session.remark(frame, shown);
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
