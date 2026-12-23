import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { SqliteGraphStore } from "@desirepath/memory";
import { VisionPerceiver } from "@desirepath/vision";
import type { Candidate, DecisionModel, DecisionRequest } from "@desirepath/core";
import { Agent } from "./Agent.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { throwingDeps } from "./testing/throwingDeps.js";
import { canvasDeps, canvasDetector, decoyDetector } from "./testing/canvasVision.js";
import { FallbackPerceiver, VisionSession } from "./vision/index.js";
import { VisionDecisionModel } from "./vision/VisionDecisionModel.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const GOAL = "draw a red rectangle and save";
const isDone = (p: Page) => p.evaluate("window.__result?.saved === true").then(Boolean);
const sessionFor = (detector: typeof canvasDetector) =>
  new VisionSession({ load: async () => new VisionPerceiver(detector) });

async function open(): Promise<Page> {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/canvas-editor.html`);
  return page;
}

describe("vision marks always match the offered candidates", () => {
  it("never draws or numbers a candidate the loop guard withheld", async () => {
    const session = sessionFor(canvasDetector);
    const page = await open();
    const frame = await session.capture(page, new AbortController().signal);
    if (!frame) throw new Error("no frame");
    expect(Object.keys(frame.screenshot.marks)).toHaveLength(8);
    const seen: DecisionRequest[] = [];
    const inner: DecisionModel = {
      decide: async (req) => {
        seen.push(req);
        return { kind: "choice", candidateId: "v1", confidence: 1, decidedBy: "vision" };
      },
    };
    const withheld = frame.candidates[0]?.id ?? "";
    const offered = frame.candidates.filter((c) => c.id !== withheld);
    const result = await new VisionDecisionModel(session, inner).decide(
      { goal: { text: GOAL } as never, state: {} as never, candidates: offered },
      new AbortController().signal,
    );
    const marks = seen[0]?.screenshot?.marks ?? {};
    expect(Object.values(marks)).toEqual(offered.map((c) => c.id)); // renumbered 1..7 over the offer
    expect(Object.values(marks)).not.toContain(withheld);
    expect(Object.keys(marks)).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
    expect(seen[0]?.screenshot?.png).not.toEqual(frame.screenshot.png);
    expect(result).toMatchObject({ kind: "choice", candidate: { id: "v1" } });
    expect(session.cached()).toBe(frame); // the observer's frame is not replaced
  });

  it("completes the 5-step task after a no-effect decoy click, then replays with 0 model calls", async () => {
    const store = new SqliteGraphStore(":memory:");
    const session = sessionFor(decoyDetector);
    // Mark 1 is the decoy (no effect -> blocked in that state). The blocked box leaves the image, so
    // red is mark 1 on the next call (before the fix: "matches no mark"). Once red changes the state
    // the decoy is offered again as mark 1, hence 6, 4, 8, 9 for rectangle, corner A, corner B, save.
    const deps = canvasDeps([1, 1, 6, 4, 8, 9], session);
    const page = await open();
    const first = await new Agent(page, {}, { ...deps, store, isDone }).run(GOAL);
    expect(first.reason).toBe("goal reached");
    expect(first.success).toBe(true);
    expect(first.metrics.byRung).toMatchObject({ vision: 6 });
    expect(await page.evaluate("window.__result")).toMatchObject({ saved: true, color: "red" });

    const fake = throwingDeps();
    const replayPage = await open();
    const second = await new Agent(replayPage, {}, { ...fake, vision: session, store, isDone }).run(
      "Draw a red rectangle, then save",
    );
    expect(second).toMatchObject({ success: true, llmCalls: 0 });
    expect(fake.calls()).toBe(0);
    expect(deps.llm.doGenerateCalls).toHaveLength(6);
    store.close();
  }, 30_000);

  it("looks at a page whose controls the DOM lists when the text rungs found none that fits", async () => {
    const session = sessionFor(canvasDetector);
    const dom: Candidate = {
      id: "c0",
      role: "button",
      name: "Menu",
      actions: ["click"],
      box: { x: 0, y: 0, w: 10, h: 10 },
      source: "dom",
      locator: "button",
    };
    const signal = new AbortController().signal;
    const perceiver = new FallbackPerceiver({ perceive: async () => [dom] }, session);
    const candidates = await perceiver.perceive(await open(), signal);
    expect(candidates).toEqual([dom]);
    const inner: DecisionModel = {
      decide: async (req) =>
        req.screenshot
          ? { kind: "choice", candidateId: "v1", confidence: 1, decidedBy: "vision" }
          : { kind: "none", reason: "no screenshot" },
    };
    const result = await new VisionDecisionModel(session, inner).decide(
      { goal: { text: GOAL } as never, state: {} as never, candidates },
      signal,
    );
    expect(result).toMatchObject({ kind: "choice", candidate: { id: "v1", source: "vision" } });
  });
});
