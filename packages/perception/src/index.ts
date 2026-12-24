export { DomPerceiver, type DomPerceiverOptions } from "./DomPerceiver.js";
export { buildPerceptionScript } from "./perceptionScript.js";
export { SideEffectMonitor, type SideEffectReport } from "./SideEffectMonitor.js";
export { locatorFor, type LocatorInput } from "./locatorFor.js";
export { ID_ATTRIBUTE } from "./rawCandidate.js";
export { probeBlindSpots, blindRegions, centerInside, type BlindSpot } from "./blindSpots.js";
export { linkOrigins } from "./linkOrigins.js";
export { collectEvidence } from "./pageEvidence.js";
export { EVIDENCE_TEXT_CAP } from "./evidenceScript.js";
export { ENTER_FRAME, walkFrames } from "./frames.js";
export {
  INSPECT_ELEMENT,
  type InspectedElement,
  InspectedElementSchema,
} from "./inspectElement.js";
export { collectShown, type ShownDocument } from "./shownText.js";
export { REVEAL_PROBE, type Reveal, RevealSchema } from "./revealProbe.js";
export { COVER_PROBE, CoverSchema } from "./coverProbe.js";
export { FIELD_KEEPS, FIELD_PROBE, FieldProbeSchema } from "./fieldProbe.js";
export { findTagged } from "./tagged.js";
