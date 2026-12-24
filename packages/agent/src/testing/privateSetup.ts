import { createAnthropic } from "@ai-sdk/anthropic";
import type { Page } from "playwright";
import {
  CascadeGrounder,
  JevClient,
  JevPartChecker,
  JevRanker,
  JevStepChecker,
  LlmDecisionModel,
  LlmGoalJudge,
  LlmPlanner,
  LlmScripter,
  LlmTextFiller,
  type Logger,
  RankerDecisionModel,
} from "@desirepath/decision";
import { type Detector, type TextReader, VisionPerceiver } from "@desirepath/vision";
import type { AgentDeps } from "../AgentDeps.js";
import { VisionSession, withVisionRung } from "../vision/index.js";

/** Values no text holds by accident. */
export const PRIVATE = {
  firstName: "Zebulon",
  email: "zebulon.quark+x@example.com",
  password: "Kestrel!moth-77",
  card: "4929123456781234",
  pin: "73",
};

const squeezed = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

function decoded(text: string): string {
  return text.replace(/(?:%[0-9a-f]{2})+/gi, (part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  });
}

/** The variables whose value occurs in the text, whatever its case, spacing or encoding. */
export function leaksIn(text: string): string[] {
  const seen = [text, decoded(text), decoded(text.replace(/<[^>]*>/g, ""))].map(squeezed);
  return Object.entries(PRIVATE)
    .filter(([name]) => name !== "pin")
    .filter(([, value]) => seen.some((s) => s.includes(squeezed(value))))
    .map(([name]) => name);
}

/** The closed component and the drawing of private.html, which only pixels show. */
export function privateEyes(page: Page): { detector: Detector; reader: TextReader } {
  const detector: Detector = {
    detect: async () => {
      const boxes = await Promise.all(
        ["x-sesame", "canvas"].map((s) => page.locator(s).boundingBox()),
      );
      return boxes.flatMap((b) =>
        b ? [{ x: b.x, y: b.y, w: b.width, h: b.height, confidence: 0.9 }] : [],
      );
    },
  };
  const reader: TextReader = {
    read: async (_png, boxes) =>
      boxes.map((b) => ({ text: b.h > 50 ? PRIVATE.email : "Open sesame", confidence: 0.7 })),
  };
  return { detector, reader };
}

/** The real clients of every model, all on one network. */
export function wiredDeps(
  page: Page,
  network: typeof fetch,
  extras: { logger: Logger; ocr: boolean },
): AgentDeps {
  const { logger } = extras;
  const model = createAnthropic({ apiKey: "test", fetch: network })("claude-haiku-5-5");
  const client = new JevClient({ apiKey: "test", fetch: network });
  const ranker = new JevRanker({ client, logger });
  const { detector, reader } = privateEyes(page);
  const vision = new VisionSession({
    logger,
    load: async () => new VisionPerceiver(detector),
    reader: extras.ocr ? async () => reader : undefined,
  });
  const rungs = withVisionRung(
    [
      { name: "ranker", model: new RankerDecisionModel(ranker) },
      { name: "llm", model: new LlmDecisionModel({ model }) },
    ],
    vision,
    new LlmDecisionModel({ model, decidedBy: "vision" }),
  );
  return {
    planner: new LlmPlanner({ model }),
    grounder: new CascadeGrounder({ ranker, logger }),
    partChecker: new JevPartChecker({ client }),
    stepChecker: new JevStepChecker({ client }),
    scripter: new LlmScripter({ model }),
    rungs,
    textFiller: new LlmTextFiller({ model }),
    goalJudge: new LlmGoalJudge({ model }),
    vision,
    logger,
  };
}
