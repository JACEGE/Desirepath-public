import type { DecisionModel, DecisionRequest, DecisionResult } from "@desirepath/core";
import { describeVisual } from "./describeVisual.js";
import { confidentText } from "./visibleText.js";

/**
 * Text rungs that answered below this confidence while the page has visual (pixel-only) candidates
 * hand over to the multimodal rung: the right control may be one they cannot see.
 */
export const ESCALATE_BELOW = 0.7;

/**
 * Rungs 2 and 3 reason about names. DOM candidates go through as they are; visual candidates
 * (hybrid perception) are described by the text OCR read in them, else by position and nearby text.
 * Choosing a visual one without confidently read text, or being unsure while one exists, answers
 * "none" so the cascade escalates to rung 4 with the marked screenshot. A visual candidate whose text
 * was read confidently may be chosen directly, and unsureness only escalates while some visual
 * candidate is still unread (docs/decisions/009-ocr-visual-text.md). No DOM
 * candidates at all: "none" without a model call.
 */
export class TextRungModel implements DecisionModel {
  constructor(
    private readonly inner: DecisionModel,
    private readonly escalateBelow = ESCALATE_BELOW,
  ) {}

  async decide(req: DecisionRequest, signal: AbortSignal): Promise<DecisionResult> {
    const dom = req.candidates.filter((c) => c.source === "dom");
    if (dom.length === 0) return { kind: "none", reason: "no DOM candidates" };
    const visual = req.candidates.filter((c) => c.source === "vision");
    if (visual.length === 0) return this.inner.decide({ ...req, candidates: dom }, signal);
    const described = [...dom, ...visual.map((v) => describeVisual(v, dom))];
    const result = await this.inner.decide({ ...req, candidates: described }, signal);
    if (result.kind === "none") return result;
    const chosen = visual.find((v) => v.id === result.candidateId);
    if (chosen && confidentText(chosen) === undefined) {
      return { kind: "none", reason: "chose a visual candidate: escalating to the vision rung" };
    }
    // Unsure while a region the text cannot describe exists: the right control may be that one.
    // When every visual candidate was read, the rung weighed all of them; its own threshold decides.
    const unread = visual.some((v) => confidentText(v) === undefined);
    return unread && result.confidence < this.escalateBelow
      ? { kind: "none", reason: `unsure (${result.confidence}) with unread regions: escalating` }
      : result;
  }
}
