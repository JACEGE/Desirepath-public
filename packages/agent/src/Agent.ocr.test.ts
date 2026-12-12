import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteGraphStore } from "@desirepath/memory";
import type { Logger } from "@desirepath/decision";
import { type Detector, type TextReader, VisionPerceiver } from "@desirepath/vision";
import { Agent } from "./Agent.js";
import { type Harness, startHarness } from "./testing/harness.js";
import type { FixtureServer } from "./testing/testServer.js";
import {
  checkoutDeps,
  checkoutDetector,
  openCheckout,
  paid,
  startFrameServer,
  visualMarkModel,
} from "./testing/mixedCheckout.js";
import { askingConfirm, fakeReader, hasRealOcr, realOcr } from "./testing/ocrCheckout.js";
import type { ScriptStep } from "./testing/scriptedLlm.js";
import { VisionSession, loadTextReader } from "./vision/index.js";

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
const FILLS: ScriptStep[] = [
  { role: "textbox", name: "Name" },
  { role: "textbox", name: "Email" },
];
/** The text rung picks the visual region whose description carries a caption. */
const BY_TEXT: ScriptStep = { match: /button-like region/ };

async function open(frameQuery = "") {
  const page = await h.newPage();
  await openCheckout(page, h.server.baseUrl, frames, frameQuery);
  return page;
}

type ReaderOption = TextReader | undefined;

function sessionFor(detector: Detector, reader?: ReaderOption) {
  return new VisionSession({
    load: async () => new VisionPerceiver(detector),
    reader: reader ? async () => reader : undefined,
  });
}

/** The detector with the pay box narrower on both sides: another xy and another region signature. */
function moved(inner: Detector): Detector {
  return {
    detect: async (png, signal) =>
      (await inner.detect(png, signal)).map((b, i) =>
        i === 0 ? { ...b, x: b.x + 30, w: b.w - 60 } : b,
      ),
  };
}

function deps(
  page: Awaited<ReturnType<typeof open>>,
  options: {
    script: ScriptStep[];
    reader?: ReaderOption;
    element?: Parameters<typeof checkoutDeps>[3];
    detector?: (d: Detector) => Detector;
  },
) {
  const detector = (options.detector ?? ((d) => d))(checkoutDetector(page));
  return checkoutDeps(
    detector,
    options.script,
    sessionFor(detector, options.reader),
    options.element,
  );
}

describe.skipIf(!hasRealOcr)("real PP-OCR on the payment iframe", () => {
  it("reads 'Pay now', lets a TEXT rung choose it with 0 vision calls and still asks confirm", async () => {
    const store = new SqliteGraphStore(":memory:");
    const page = await open();
    const confirm = askingConfirm(() => true);
    const { deps: d, text, vision } = deps(page, { script: [...FILLS, BY_TEXT], reader: realOcr });
    const result = await new Agent(page, config, {
      ...d,
      store,
      isDone: paid,
      confirm,
    }).run(GOAL);
    expect(result).toMatchObject({ success: true, steps: 3 });
    expect(result.metrics.byRung.vision).toBe(0);
    expect(vision.doGenerateCalls).toHaveLength(0);
    expect(JSON.stringify(text.doGenerateCalls.at(-1)?.prompt)).toContain("button-like region");
    expect(confirm.asked).toHaveLength(1);
    expect(JSON.stringify(store.loadGraph().allTransitions())).toContain('"visibleText":"Pay now"');
    store.close();
  }, 30_000);

  it("denies the same click without a confirm callback: nothing is paid, the reason names the action", async () => {
    const page = await open();
    const { deps: d } = deps(page, { script: [...FILLS, BY_TEXT], reader: realOcr });
    const result = await new Agent(
      page,
      { ...config, dbPath: ":memory:" },
      { ...d, isDone: paid },
    ).run(GOAL);
    expect(result.success).toBe(false);
    expect(await page.evaluate("window.__result")).toBeNull();
    expect(result.reason).toContain('denied irreversible action "Pay now"');
  }, 30_000);

  it("replays a moved harmless button of the same text with 0 model calls", async () => {
    const store = new SqliteGraphStore(":memory:");
    const page1 = await open("?label=Save%20draft");
    const first = deps(page1, { script: [...FILLS, BY_TEXT], reader: realOcr });
    const learned = await new Agent(page1, config, { ...first.deps, store, isDone: paid }).run(
      GOAL,
    );
    expect(learned).toMatchObject({ success: true });
    expect(first.vision.doGenerateCalls).toHaveLength(0);

    const page = await open("?label=Save%20draft");
    const again = deps(page, { script: [], reader: realOcr, detector: moved });
    const second = await new Agent(page, config, { ...again.deps, store, isDone: paid }).run(GOAL);
    expect(second).toMatchObject({ success: true, llmCalls: 0 });
    expect(second.metrics.byRung.graph).toBe(3);
    expect(again.text.doGenerateCalls).toHaveLength(0);
    expect(again.vision.doGenerateCalls).toHaveLength(0);
    store.close();
  }, 40_000);

  it("does not click a DIFFERENT lone visual button on replay", async () => {
    const store = new SqliteGraphStore(":memory:");
    const page1 = await open("?label=Save%20draft");
    const first = deps(page1, { script: [...FILLS, BY_TEXT], reader: realOcr });
    await new Agent(page1, config, { ...first.deps, store, isDone: paid }).run(GOAL);

    const page = await open("?label=Archive");
    const again = deps(page, {
      script: [],
      reader: realOcr,
      element: visualMarkModel("archive button", false),
    });
    const second = await new Agent(page, config, { ...again.deps, store, isDone: paid }).run(GOAL);
    expect(second.success).toBe(false);
    expect(await page.evaluate("window.__result")).toBeNull();
    expect(again.vision.doGenerateCalls).toHaveLength(1); // handed to the cascade, which found nothing to click
    store.close();
  }, 40_000);

  it("reads German captions and gates them", async () => {
    for (const caption of ["Jetzt bezahlen", "Löschen"]) {
      const page = await open(`?label=${encodeURIComponent(caption)}`);
      const confirm = askingConfirm(() => false);
      const { deps: d, text } = deps(page, {
        script: [...FILLS, BY_TEXT],
        reader: realOcr,
        element: "page heading",
      });
      const result = await new Agent(
        page,
        { ...config, dbPath: ":memory:" },
        {
          ...d,
          isDone: paid,
          confirm,
        },
      ).run(GOAL);
      const prompts = text.doGenerateCalls.map((c) => JSON.stringify(c.prompt));
      expect(prompts.some((p) => p.includes("button-like region") && p.includes(caption))).toBe(
        true,
      );
      expect(confirm.asked).toHaveLength(1);
      // Chosen by the text rung (no model label), gated by what the OCR read.
      expect(confirm.asked[0]).toMatchObject({ target: { visibleText: caption } });
      expect(confirm.asked[0]).not.toHaveProperty("target.label");
      expect(result.success).toBe(false);
      expect(await page.evaluate("window.__result")).toBeNull();
    }
  }, 60_000);

  it("keeps escalating an icon without text to the multimodal rung", async () => {
    const page = await open("?icon=1");
    const { deps: d, vision } = deps(page, {
      script: [...FILLS, { match: /region at x=|unlabeled clickable region/ }],
      reader: realOcr,
      element: "plus icon",
    });
    const result = await new Agent(
      page,
      { ...config, dbPath: ":memory:" },
      { ...d, isDone: paid },
    ).run(GOAL);
    expect(vision.doGenerateCalls).toHaveLength(1);
    expect(result.success).toBe(true);
    expect(result.metrics.byRung.vision).toBe(1);
  }, 30_000);
});

describe("OCR safety gate and denials (scripted OCR)", () => {
  it("gates a control the model calls 'Continue' but OCR reads as 'Pay now'", async () => {
    const page = await open();
    const confirm = askingConfirm(() => false);
    const { deps: d, vision } = deps(page, {
      script: FILLS,
      reader: fakeReader("Pay now"),
      element: "Continue",
    });
    const result = await new Agent(
      page,
      { ...config, dbPath: ":memory:" },
      {
        ...d,
        isDone: paid,
        confirm,
      },
    ).run(GOAL);
    expect(confirm.asked.length).toBeGreaterThan(0);
    expect(confirm.asked[0]).toMatchObject({
      target: { label: "Continue", visibleText: "Pay now" },
    });
    expect(vision.doGenerateCalls).toHaveLength(2);
    expect(result.success).toBe(false);
    expect(await page.evaluate("window.__result")).toBeNull();
  }, 30_000);

  it("asks once per run, although the layout shift re-detects the box elsewhere", async () => {
    const page = await open();
    const confirm = askingConfirm(() => false);
    const { deps: d } = deps(page, {
      script: [...FILLS, BY_TEXT, { role: "link", name: "Continue" }, BY_TEXT, BY_TEXT],
      reader: fakeReader("Pay now"),
    });
    const result = await new Agent(
      page,
      { ...config, dbPath: ":memory:" },
      {
        ...d,
        isDone: paid,
        confirm,
      },
    ).run(GOAL);
    expect(await page.evaluate("window.__clicks")).toEqual(["continue"]); // the box moved by 33 px
    expect(confirm.asked).toHaveLength(1);
    expect(result.success).toBe(false);
    expect(result.reason).toContain('denied irreversible action "Pay now"');
    expect(await page.evaluate("window.__result")).toBeNull();
  }, 30_000);

  it("asks once per run by the model's label when OCR is not available", async () => {
    const page = await open();
    const confirm = askingConfirm(() => false);
    const none: ScriptStep = { role: "none", name: "none" };
    const { deps: d, vision } = deps(page, {
      script: [...FILLS, none, { role: "link", name: "Continue" }, none],
    });
    const result = await new Agent(
      page,
      { ...config, dbPath: ":memory:" },
      {
        ...d,
        isDone: paid,
        confirm,
      },
    ).run(GOAL);
    expect(vision.doGenerateCalls.length).toBeGreaterThanOrEqual(2);
    expect(confirm.asked).toHaveLength(1);
    expect(result.reason).toContain('denied irreversible action "pay button"');
  }, 30_000);

  it("behaves as before when the OCR model is missing, with one warning", async () => {
    const warnings: string[] = [];
    const logger: Logger = { warn: (m) => void warnings.push(m) };
    const page = await open();
    const confirm = askingConfirm((a) => a.kind === "click" && /pay/i.test(a.target.label ?? ""));
    const detector = checkoutDetector(page);
    const session = new VisionSession({
      load: async () => new VisionPerceiver(detector),
      reader: () => loadTextReader({ modelPath: "/nonexistent/rec.onnx", logger }),
    });
    const { deps: d, vision } = checkoutDeps(detector, FILLS, session);
    const result = await new Agent(
      page,
      { ...config, dbPath: ":memory:" },
      {
        ...d,
        isDone: paid,
        confirm,
      },
    ).run(GOAL);
    expect(result.success).toBe(true);
    expect(vision.doGenerateCalls).toHaveLength(1);
    expect(warnings.filter((w) => w.includes("OCR disabled"))).toHaveLength(1);
  }, 30_000);
});
