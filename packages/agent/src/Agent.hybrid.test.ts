import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteGraphStore } from "@desirepath/memory";
import type { Logger } from "@desirepath/decision";
import { Agent } from "./Agent.js";
import { type Harness, scriptedDeps, startHarness } from "./testing/harness.js";
import { throwingDeps } from "./testing/throwingDeps.js";
import type { FixtureServer } from "./testing/testServer.js";
import {
  allowPayOnly,
  checkoutDeps,
  checkoutDetector,
  openCheckout,
  paid,
  payButtonBox,
  startFrameServer,
  visualMarkModel,
} from "./testing/mixedCheckout.js";
import { VisionSession, withVisionRung } from "./vision/index.js";
import { LlmDecisionModel } from "@desirepath/decision";
import { VisionPerceiver } from "@desirepath/vision";

let h: Harness;
let frames: FixtureServer;
beforeAll(async () => {
  h = await startHarness();
  frames = await startFrameServer();
});
afterAll(async () => {
  await h.close();
  await frames.close();
});

const config = { variables: { name: "Ada Lovelace", email: "ada@example.com" } };
const GOAL = "fill in name and email and pay";

async function open() {
  const page = await h.newPage();
  await openCheckout(page, h.server.baseUrl, frames);
  return page;
}

describe("hybrid perception on a mixed page (DOM form + cross-origin payment iframe)", () => {
  it("offers the frame button as a visual candidate, pays through rung 4, replays with 0 model calls", async () => {
    const store = new SqliteGraphStore(":memory:");
    const page = await open();
    const detector = checkoutDetector(page);
    const { deps, text, vision } = checkoutDeps(detector);
    const first = await new Agent(page, config, {
      ...deps,
      store,
      isDone: paid,
      confirm: allowPayOnly,
    }).run(GOAL);
    expect(first).toMatchObject({ success: true, reason: "goal reached", steps: 3 });
    expect(first.metrics.byRung).toMatchObject({ llm: 2, vision: 1 });
    expect(await page.evaluate("window.__result")).toMatchObject({ paid: true });

    // The text rungs saw exactly one visual candidate (the frame button), described by position and text.
    const prompts = text.doGenerateCalls.map((c) => JSON.stringify(c.prompt));
    const box = await payButtonBox(page);
    const at = `x=${Math.round(box.x + box.w / 2)},y=${Math.round(box.y + box.h / 2)} size 280x56`;
    expect(prompts[0]).toContain(`unlabeled clickable region at ${at}`);
    expect(prompts[0]).toContain(`near text`);
    expect(prompts[0]?.match(/unlabeled clickable region/g)).toHaveLength(1);
    expect(vision.doGenerateCalls).toHaveLength(1);
    expect(first.transitions[2]?.action).toMatchObject({
      kind: "click",
      target: {
        role: "unknown",
        locator: `xy=${Math.round(box.x + box.w / 2)},${Math.round(box.y + box.h / 2)}`,
      },
    });
    expect(first.transitions[2]?.decidedBy).toBe("vision");
    // One detector run per new state (4 states seen by the loop), never more.
    expect(detector.calls).toBeLessThanOrEqual(4);

    const replayPage = await open();
    const replayDetector = checkoutDetector(replayPage);
    const fake = throwingDeps();
    const session = new VisionSession({ load: async () => new VisionPerceiver(replayDetector) });
    const second = await new Agent(replayPage, config, {
      ...fake,
      vision: session,
      store,
      isDone: paid,
      confirm: allowPayOnly,
    }).run("Fill in name and email, then pay");
    expect(second).toMatchObject({ success: true, steps: 3, llmCalls: 0 });
    expect(fake.calls()).toBe(0);
    expect(vision.doGenerateCalls).toHaveLength(1); // no new model call
    expect(replayDetector.calls).toBe(1); // only the visual edge needed the detector
    store.close();
  }, 30_000);

  it("leaves pure DOM pages alone: no detector run, no visual candidate", async () => {
    const page = await h.newPage();
    await page.goto(`${h.server.baseUrl}/login.html`);
    const detector = checkoutDetector(page);
    const text = scriptedDeps(
      [
        { role: "textbox", name: "Email" },
        { role: "textbox", name: "Password" },
        { role: "button", name: "Sign in" },
      ],
      "Log out",
    );
    const session = new VisionSession({ load: async () => new VisionPerceiver(detector) });
    const rungs = withVisionRung(
      text.rungs,
      session,
      new LlmDecisionModel({ model: visualMarkModel(), decidedBy: "vision" }),
    );
    const result = await new Agent(
      page,
      { variables: { email: "a@b.co", password: "pw" }, dbPath: ":memory:" },
      { ...text, rungs, vision: session },
    ).run("log in");
    expect(result.success).toBe(true);
    expect(detector.calls).toBe(0);
    expect(JSON.stringify(text.llm.doGenerateCalls)).not.toContain("unlabeled");
  }, 30_000);

  it("behaves as before when vision is missing: DOM only, one warning, no crash", async () => {
    const warnings: string[] = [];
    const logger: Logger = { warn: (m) => void warnings.push(m) };
    const session = new VisionSession({ logger, modelPath: "/nonexistent/ui-detr.onnx" });
    const page = await open();
    const { deps, text } = checkoutDeps(
      checkoutDetector(page),
      [
        { role: "textbox", name: "Name" },
        { role: "textbox", name: "Email" },
        { role: "link", name: "Continue" },
      ],
      session,
    );
    const result = await new Agent(
      page,
      { ...config, dbPath: ":memory:" },
      {
        ...deps,
        isDone: paid,
        logger,
      },
    ).run(GOAL);
    expect(result.success).toBe(false);
    expect(JSON.stringify(text.doGenerateCalls)).not.toContain("unlabeled");
    expect(warnings.filter((w) => w.includes("vision (rung 4) disabled"))).toHaveLength(1);
    expect(await page.evaluate("window.__result")).toBeNull();
  }, 30_000);
});
