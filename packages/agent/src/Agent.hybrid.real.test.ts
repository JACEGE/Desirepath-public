import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { DomPerceiver } from "@desirepath/perception";
import { DEFAULT_MODEL_PATH, MODEL_ENV } from "@desirepath/vision";
import { type Harness, startHarness } from "./testing/harness.js";
import type { FixtureServer } from "./testing/testServer.js";
import { Agent } from "./Agent.js";
import {
  allowPayOnly,
  checkoutDeps,
  checkoutDetector,
  openCheckout,
  paid,
  payButtonBox,
  startFrameServer,
} from "./testing/mixedCheckout.js";
import { FallbackPerceiver, type HybridOptions, VisionSession } from "./vision/index.js";

const modelPath = process.env[MODEL_ENV] ?? DEFAULT_MODEL_PATH;
const CLEAN = ["login", "login-modal", "form", "list-filter", "spa-tabs", "dead-end"];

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

const signal = new AbortController().signal;

/** Hybrid perception of the page's current state with the real detector: extras and cost. */
async function hybridOf(page: Page, mode: HybridOptions["mode"], session: VisionSession) {
  const perceiver = new FallbackPerceiver(new DomPerceiver(), session, { mode, maxExtras: 12 });
  const dom = await perceiver.perceive(page, signal);
  const started = performance.now();
  const all = await perceiver.augment(page, dom, signal);
  const ms = Math.round(performance.now() - started);
  return { dom, extras: all.filter((c) => c.source === "vision"), ms };
}

describe.skipIf(!existsSync(modelPath))("hybrid perception with the real UI-DETR", () => {
  it("adds nothing on clean DOM pages (auto) and reports the detector cost per new state", async () => {
    const session = new VisionSession();
    const warm = await h.newPage();
    await warm.goto(`${h.server.baseUrl}/canvas-editor.html`);
    await session.capture(warm, signal); // warm-up: loads the ONNX session
    const lines: string[] = [];
    for (const name of CLEAN) {
      const page = await h.newPage();
      await page.goto(`${h.server.baseUrl}/${name}.html`);
      const auto = await hybridOf(page, "auto", session);
      const always = await hybridOf(page, "always", session);
      lines.push(
        `${name}: auto +${auto.extras.length} (${auto.ms}ms), always +${always.extras.length} (${always.ms}ms), dom ${auto.dom.length}`,
      );
      expect(auto.extras).toEqual([]);
    }
    process.stdout.write(`hybrid on clean pages\n  ${lines.join("\n  ")}\n`);
  }, 60_000);

  it("finds the cross-origin frame button on mixed-checkout.html, in auto and always mode", async () => {
    const session = new VisionSession();
    const page = await h.newPage();
    await openCheckout(page, h.server.baseUrl, frames);
    const box = await payButtonBox(page);
    const center = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
    const contains = (c: { box: { x: number; y: number; w: number; h: number } }) =>
      center.x >= c.box.x &&
      center.x <= c.box.x + c.box.w &&
      center.y >= c.box.y &&
      center.y <= c.box.y + c.box.h;
    const auto = await hybridOf(page, "auto", session);
    const always = await hybridOf(page, "always", session);
    process.stdout.write(
      `mixed-checkout: auto +${auto.extras.length} (${auto.ms}ms), always +${always.extras.length} (${always.ms}ms), dom ${auto.dom.length}\n`,
    );
    expect(auto.extras.some(contains)).toBe(true);
    expect(always.extras.some(contains)).toBe(true);
    expect(auto.extras.length).toBeLessThanOrEqual(always.extras.length);
  }, 60_000);

  it("pays on mixed-checkout.html end to end with the real detector and a scripted multimodal model", async () => {
    const session = new VisionSession();
    const page = await h.newPage();
    await openCheckout(page, h.server.baseUrl, frames);
    const { deps, vision } = checkoutDeps(checkoutDetector(page), undefined, session);
    const result = await new Agent(
      page,
      { dbPath: ":memory:", variables: { name: "Ada", email: "ada@example.com" } },
      { ...deps, isDone: paid, confirm: allowPayOnly },
    ).run("fill in name and email and pay");
    expect(result).toMatchObject({ success: true, steps: 3 });
    expect(vision.doGenerateCalls).toHaveLength(1);
  }, 60_000);
});
