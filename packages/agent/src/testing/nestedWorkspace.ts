import type { Page } from "playwright";
import type { PartChecker, PartCheckRequest, PartFinding } from "@desirepath/core";
import { type Detector, type TextReader, VisionPerceiver } from "@desirepath/vision";
import { VisionSession } from "../vision/index.js";
import type { Turn, Wanted } from "./scriptedPlan.js";

export const WORKSPACE_TASK =
  "Open the menu and go to Settings, open the Integrations tab and add a connection named Acme Labs: " +
  "choose the Europe (EU) region, enable sync and save it. " +
  "Then turn on alerts, accept the terms and publish the connection.";

const click = (target: string): Wanted => ({ kind: "click", target });

/** One plan per page look, as a real planner needs them. */
export const WORKSPACE_PLAN: readonly Turn[] = [
  [click("Menu"), click("Settings"), click("Integrations"), click("Add connection")],
  [
    { kind: "fill", target: "Connection name", text: "Acme Labs" },
    click("Europe (EU)"),
    click("Enable sync"),
    click("Save connection"),
  ],
  [click("Turn on alerts"), click("Accept terms")],
  [click("Publish connection")],
];

type State = { terms: boolean; published: boolean };

/**
 * Stands in for the detector and the OCR on nested-workspace.html: the button in the closed shadow
 * root and the one painted on the canvas, which no DOM perception can list.
 */
export function workspaceVision(page: Page): VisionSession {
  const detector: Detector = {
    detect: async () => {
      const terms = await page.locator("terms-box").boundingBox();
      const canvas = await page.locator("#publish").boundingBox();
      if (!terms || !canvas) return [];
      return [
        { x: terms.x + terms.width - 135, y: terms.y, w: 130, h: terms.height, confidence: 0.9 },
        { x: canvas.x + 20, y: canvas.y + 14, w: 240, h: 52, confidence: 0.8 },
      ];
    },
  };
  const reader: TextReader = {
    read: async (_png, boxes) => {
      const { published } = await page.evaluate<State>("window.__state");
      const drawn = published ? "Published" : "Publish connection";
      return boxes.map((b) => ({ text: b.w > 200 ? drawn : "Accept terms", confidence: 0.97 }));
    },
  };
  return new VisionSession({
    load: async () => new VisionPerceiver(detector),
    reader: async () => reader,
  });
}

export const published = (page: Page): Promise<boolean> =>
  page.evaluate<boolean>("window.__result?.published === true && window.__result.terms");

/** The parts of the task whose proof is a click no text of the page speaks of, and that click. */
const NEEDS: Readonly<Record<string, string>> = {
  "accept the terms": "Accept terms",
  "publish the connection": "Publish connection",
};

/** Misses those two parts unless their clicks are among the steps that worked, as Jev does. */
export function workspaceChecker(): PartChecker & { requests: PartCheckRequest[] } {
  const requests: PartCheckRequest[] = [];
  const find = (part: string, { proofs, steps }: PartCheckRequest): PartFinding => {
    const label = NEEDS[part];
    const best = proofs.find(
      (p) => label === undefined || (p.kind === "step" && steps[p.step - 1]?.label === label),
    );
    return { part, shown: best ? 1 : 0, contradicted: 0, missing: best ? 0 : 1, idle: 0, best };
  };
  return {
    requests,
    check: async (req) => {
      requests.push(req);
      return req.parts.map(({ text }) => find(text, req));
    },
  };
}
