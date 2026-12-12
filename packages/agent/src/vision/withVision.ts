import type { DecisionModel } from "@desirepath/core";
import type { Rung } from "@desirepath/decision";
import { TextRungModel } from "./TextRungModel.js";
import { VisionDecisionModel } from "./VisionDecisionModel.js";
import type { VisionSession } from "./VisionSession.js";

/**
 * Appends rung 4 after the given rungs and lets those see visual candidates only as text
 * (TextRungModel). `visionModel` must be a multimodal DecisionModel (an LlmDecisionModel that sends
 * the screenshot).
 */
export function withVisionRung(
  rungs: readonly Rung[],
  session: VisionSession,
  visionModel: DecisionModel,
): Rung[] {
  return [
    ...rungs.map((r) => ({ ...r, model: new TextRungModel(r.model) })),
    { name: "vision", model: new VisionDecisionModel(session, visionModel) },
  ];
}
