import type { Page } from "playwright";
import { LlmDecisionModel } from "@desirepath/decision";
import { createFakeLanguageModel } from "@desirepath/decision/testing";
import { type Detector, VisionPerceiver } from "@desirepath/vision";
import type { AgentDeps } from "../AgentDeps.js";
import type { ConfirmFn } from "../irreversible.js";
import { VisionSession, withVisionRung } from "../vision/index.js";
import { scriptedDeps } from "./harness.js";
import type { ScriptStep } from "./scriptedLlm.js";
import { startFixtureServer, type FixtureServer } from "./testServer.js";

/** The page's "Pay now" button inside the iframe (frame at its box + the button's offset in the frame). */
export async function payButtonBox(page: Page) {
  const frame = await page.locator("#pay-frame").boundingBox();
  if (!frame) throw new Error("no payment frame");
  return { x: frame.x + 20, y: frame.y + 22, w: 280, h: 56 };
}

/**
 * Fake UI-DETR for mixed-checkout.html: the pay button, boxes over the DOM controls (must be
 * subtracted) and the page heading (outside every blind spot). `calls` counts detector runs.
 */
export function checkoutDetector(page: Page): Detector & { calls: number } {
  const detector = {
    calls: 0,
    detect: async () => {
      detector.calls += 1;
      const boxes = [
        await payButtonBox(page),
        ...(await Promise.all(
          ["#name", "#email", "#continue", "h1"].map((s) => page.locator(s).boundingBox()),
        )),
      ];
      return boxes.flatMap((b, i) =>
        b
          ? [
              {
                x: b.x,
                y: b.y,
                w: "width" in b ? b.width : b.w,
                h: "height" in b ? b.height : b.h,
                confidence: 0.9 - i * 0.05,
              },
            ]
          : [],
      );
    },
  };
  return detector;
}

/** Opens mixed-checkout.html with its payment frame served from `frames` (another origin). */
export async function openCheckout(
  page: Page,
  base: string,
  frames: FixtureServer,
  frameQuery = "",
) {
  const frame = encodeURIComponent(`${frames.baseUrl}/mixed-checkout-frame.html${frameQuery}`);
  await page.goto(`${base}/mixed-checkout.html?frame=${frame}`);
  await page.locator("#pay-frame").waitFor();
  await page.frameLocator("#pay-frame").locator("#host").waitFor({ state: "attached" });
}

export const startFrameServer = startFixtureServer;

/** Fills name and email as scripted, then tries the visual region (the frame button). */
export const CHECKOUT_SCRIPT: readonly ScriptStep[] = [
  { role: "textbox", name: "Name" },
  { role: "textbox", name: "Email" },
];

/** Multimodal stand-in: clicks the mark of the visual (role-less) line of the prompt. */
export function visualMarkModel(element: string | null = "pay button", pick = true) {
  return createFakeLanguageModel((prompt) => {
    const mark = /^- mark (\d+) \| actions/m.exec(prompt)?.[1];
    return {
      mark: mark === undefined || !pick ? null : Number(mark),
      confidence: 0.9,
      ...(element === null ? {} : { element }),
      reason: "scripted",
    };
  });
}

/**
 * Text rungs (scripted: fill name, fill email, then whatever `pick` says) + rung 4 with a fake
 * multimodal model, on a vision session driven by `detector`.
 */
export function checkoutDeps(
  detector: Detector,
  script: readonly ScriptStep[] = CHECKOUT_SCRIPT,
  session = new VisionSession({ load: async () => new VisionPerceiver(detector) }),
  element: string | null | ReturnType<typeof visualMarkModel> = "pay button",
) {
  const text = scriptedDeps(script, "never present");
  const vision =
    typeof element === "object" && element !== null ? element : visualMarkModel(element);
  const rungs = withVisionRung(
    text.rungs,
    session,
    new LlmDecisionModel({ model: vision, decidedBy: "vision" }),
  );
  const deps: Pick<AgentDeps, "rungs" | "textFiller" | "goalJudge" | "vision"> = {
    rungs,
    textFiller: text.textFiller,
    goalJudge: text.goalJudge,
    vision: session,
  };
  return { deps, text: text.llm, vision, session };
}

/** Confirm callback for the mixed-checkout fixture: allows only a click the model read as the pay button. */
export const allowPayOnly: ConfirmFn = async (action) =>
  action.kind === "click" && /\bpay\b/i.test(action.target.label ?? "");

export const paid = (p: Page) => p.evaluate("window.__result?.paid === true").then(Boolean);
