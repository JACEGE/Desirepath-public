import type { DecisionModel } from "@desirepath/core";
import type { Rung } from "@desirepath/decision";
import { DomOnlyModel } from "./DomOnlyModel.js";
import { VisionDecisionModel } from "./VisionDecisionModel.js";
import type { VisionSession } from "./VisionSession.js";

/**
 * Appends rung 4 after the given rungs and restricts those to DOM candidates.
 * `visionModel` must be a multimodal DecisionModel (an LlmDecisionModel that sends the screenshot).
 */
export function withVisionRung(
  rungs: readonly Rung[],
  session: VisionSession,
  visionModel: DecisionModel,
): Rung[] {
  return [
    ...rungs.map((r) => ({ ...r, model: new DomOnlyModel(r.model) })),
    { name: "vision", model: new VisionDecisionModel(session, visionModel) },
  ];
}
