import { DEFAULT_MAX_CANDIDATES } from "@desirepath/decision";
import type { Candidate, DecisionModel, DecisionRequest, DecisionResult } from "@desirepath/core";
import type { VisionFrame, VisionSession } from "./VisionSession.js";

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
    // The text OCR reads in the offered boxes travels with the chosen candidate to the safety gate.
    const candidates = await this.session.readText(this.offered(req, frame), signal);
    const screenshot = await this.screenshotFor(frame, candidates);
    const result = await this.inner.decide({ ...req, candidates, screenshot }, signal);
    if (result.kind === "none") return result;
    const candidate = candidates.find((c) => c.id === result.candidateId);
    return candidate ? { ...result, candidate } : result;
  }

  /**
   * What the model may pick. Hybrid page (DOM candidates + visual extras): exactly the offered
   * list, DOM and visual, marked together. Vision-only page: the frame's boxes still offered.
   * DOM page the text rungs gave up on: all the frame's boxes. Capped, visual ones kept first.
   */
  private offered(req: DecisionRequest, frame: VisionFrame): Candidate[] {
    const dom = req.candidates.filter((c) => c.source === "dom");
    const visual = req.candidates.filter((c) => c.source === "vision");
    if (visual.length === 0) return frame.candidates.slice(0, DEFAULT_MAX_CANDIDATES);
    if (dom.length === 0) {
      const open = new Set(visual.map((c) => c.id));
      return frame.candidates.filter((c) => open.has(c.id)).slice(0, DEFAULT_MAX_CANDIDATES);
    }
    return [...dom.slice(0, Math.max(0, DEFAULT_MAX_CANDIDATES - visual.length)), ...visual];
  }

  private screenshotFor(frame: VisionFrame, shown: readonly Candidate[]) {
    const same =
      shown.length === frame.candidates.length &&
      shown.every((c, i) => c.id === frame.candidates[i]?.id);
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
