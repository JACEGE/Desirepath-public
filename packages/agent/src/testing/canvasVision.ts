import { LlmDecisionModel } from "@desirepath/decision";
import { createFakeLanguageModel } from "@desirepath/decision/testing";
import type { Detector } from "@desirepath/vision";
import { VisionPerceiver } from "@desirepath/vision";
import type { AgentDeps } from "../AgentDeps.js";
import { VisionSession, withVisionRung } from "../vision/index.js";
import { throwingDeps } from "./throwingDeps.js";

/** Hit boxes of canvas-editor.html (viewport px), in reading order = mark numbers 1..8. */
const BOXES = [
  { x: 20, y: 20, w: 48, h: 48 }, // 1 red swatch
  { x: 20, y: 80, w: 48, h: 48 }, // 2 blue swatch
  { x: 220, y: 90, w: 36, h: 36 }, // 3 corner A
  { x: 20, y: 140, w: 48, h: 48 }, // 4 green swatch
  { x: 20, y: 220, w: 48, h: 48 }, // 5 rectangle tool
  { x: 20, y: 280, w: 48, h: 48 }, // 6 ellipse tool
  { x: 640, y: 400, w: 36, h: 36 }, // 7 corner B
  { x: 20, y: 440, w: 48, h: 48 }, // 8 save
];

/** Marks to click for "draw a red rectangle and save" with the boxes above. */
export const DRAW_RED_RECTANGLE = [1, 5, 3, 7, 8];

/** Stands in for UI-DETR: the fixture's known controls, no ONNX model needed. */
export const canvasDetector: Detector = {
  detect: async () => BOXES.map((b, i) => ({ ...b, confidence: 0.9 - i * 0.01 })),
};

/**
 * Like canvasDetector plus a false positive at the very top (empty toolbar background): it sorts
 * FIRST, so it is mark 1 and every real control is shifted by one. Clicking it does nothing.
 */
export const decoyDetector: Detector = {
  detect: async (png, signal) => [
    { x: 300, y: 4, w: 30, h: 30, confidence: 0.5 },
    ...(await canvasDetector.detect(png, signal)),
  ],
};

/** What a model would say each fixture mark is (mark numbers of BOXES). */
const ELEMENTS = [
  "red swatch",
  "blue swatch",
  "corner point",
  "green swatch",
  "rectangle tool",
  "ellipse tool",
  "corner point",
  "save icon",
];

/** Fake multimodal model: call i answers the MARK NUMBER `marks[i]` (null when out of script). */
export function scriptedMarks(marks: readonly number[]) {
  return createFakeLanguageModel((_prompt, call) => {
    const mark = marks[call] ?? null;
    return {
      mark,
      confidence: 0.9,
      element: (mark === null ? undefined : ELEMENTS[mark - 1]) ?? "canvas control",
      reason: "scripted",
    };
  });
}

/** Rung 4 + vision perception wired to the fake detector and a scripted multimodal model. */
export function canvasDeps(
  marks: readonly number[],
  session = new VisionSession({ load: async () => new VisionPerceiver(canvasDetector) }),
): Pick<AgentDeps, "rungs" | "vision" | "textFiller"> & { llm: ReturnType<typeof scriptedMarks> } {
  const llm = scriptedMarks(marks);
  const visionModel = new LlmDecisionModel({ model: llm, decidedBy: "vision" });
  const { textFiller } = throwingDeps(); // the canvas goal needs no typing
  return { llm, vision: session, textFiller, rungs: withVisionRung([], session, visionModel) };
}
