import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { SqliteGraphStore } from "@desirepath/memory";
import type { Logger } from "@desirepath/decision";
import { Agent } from "./Agent.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { throwingDeps } from "./testing/throwingDeps.js";
import { canvasDeps, DRAW_RED_RECTANGLE } from "./testing/canvasVision.js";
import { VisionSession } from "./vision/index.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const GOAL = "draw a red rectangle and save";
const isDone = (p: Page) => p.evaluate("window.__result?.saved === true").then(Boolean);

async function open(): Promise<Page> {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/canvas-editor.html`);
  return page;
}

describe("Agent rung 4 (vision, set-of-marks) on a canvas-only page", () => {
  it("reaches rung 4, records xy edges, then replays with zero model calls", async () => {
    const store = new SqliteGraphStore(":memory:");
    const deps = canvasDeps(DRAW_RED_RECTANGLE);
    const firstPage = await open();
    const first = await new Agent(firstPage, {}, { ...deps, store, isDone }).run(GOAL);
    expect(first.success).toBe(true);
    expect(first.metrics.byRung).toMatchObject({ vision: 5, llm: 0, graph: 0 });
    expect(first.llmCalls).toBe(5);
    expect(deps.llm.doGenerateCalls).toHaveLength(5);
    expect(await firstPage.evaluate("window.__result")).toMatchObject({
      saved: true,
      shape: "rectangle",
      color: "red",
    });
    // The model's reading of each control is stored; none is irreversible, so no confirm is needed.
    expect(first.transitions[4]?.action).toMatchObject({ target: { label: "save icon" } });
    expect(first.transitions.map((t) => t.action)).toMatchObject([
      { kind: "click", target: { role: "unknown", locator: "xy=44,44" } },
      { kind: "click", target: { locator: "xy=44,244" } },
      { kind: "click", target: { locator: "xy=238,108" } },
      { kind: "click", target: { locator: "xy=658,418" } },
      { kind: "click", target: { locator: "xy=44,464" } },
    ]);
    const hashes = new Set(first.transitions.flatMap((t) => [t.from.hash, t.to.hash]));
    expect(hashes.size).toBe(6); // every canvas state is told apart by its region signatures

    const secondPage = await open();
    const fake = throwingDeps();
    const second = await new Agent(
      secondPage,
      {},
      { ...fake, vision: deps.vision, store, isDone },
    ).run("Draw a red rectangle, then save");
    expect(second).toMatchObject({ success: true, steps: 5, llmCalls: 0 });
    expect(second.metrics.byRung).toMatchObject({ graph: 5, vision: 0 });
    expect(fake.calls()).toBe(0);
    expect(deps.llm.doGenerateCalls).toHaveLength(5); // no new model call
    expect(await secondPage.evaluate("window.__result")).toMatchObject({ saved: true });
    store.close();
  }, 30_000);

  it("shows the model a legible full-size marked screenshot and the steps done so far", async () => {
    const deps = canvasDeps(DRAW_RED_RECTANGLE);
    const page = await open();
    await new Agent(page, { dbPath: ":memory:" }, { ...deps, isDone }).run(GOAL);
    const png = deps.vision?.cached()?.screenshot.png ?? new Uint8Array(24);
    const ihdr = new DataView(png.buffer, png.byteOffset + 16, 8);
    expect([ihdr.getUint32(0), ihdr.getUint32(4)]).toEqual([1280, 720]); // the viewport, not shrunk
    const prompts = deps.llm.doGenerateCalls.map((c) => JSON.stringify(c.prompt));
    expect(prompts[0]).not.toContain("Steps done so far");
    expect(prompts[1]).toContain(
      String.raw`1. clicked \"red swatch\" at x=44,y=44 -> state changed`,
    );
    expect(prompts[1]).toContain("- mark 5 | actions: click");
    expect(prompts[1]).not.toContain("region ");
  });

  it("is disabled with a warning, not a crash, when the ONNX model is missing", async () => {
    const warnings: string[] = [];
    const logger: Logger = { warn: (m) => void warnings.push(m) };
    const session = new VisionSession({ logger, modelPath: "/nonexistent/ui-detr.onnx" });
    const deps = canvasDeps(DRAW_RED_RECTANGLE, session);
    const result = await new Agent(
      await open(),
      { dbPath: ":memory:" },
      { ...deps, isDone, logger },
    ).run(GOAL);
    expect(result.success).toBe(false);
    expect(result.reason).toContain("no actionable candidates");
    expect(deps.llm.doGenerateCalls).toHaveLength(0);
    expect(warnings.filter((w) => w.includes("vision (rung 4) disabled"))).toHaveLength(1);
  });
});
