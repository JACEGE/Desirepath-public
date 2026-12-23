import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import type { Box } from "@desirepath/core";
import { collectShown } from "@desirepath/perception";
import { VisionPerceiver } from "@desirepath/vision";
import { type Harness, startHarness } from "../testing/harness.js";
import { ValueMask } from "../script/ValueMask.js";
import { opaqueBoxes, privateBoxes } from "./PrivateCover.js";
import { VisionSession } from "./VisionSession.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const mask = new ValueMask({ name: "Ada Lovelace", size: "XL", card: "4242424242424242" });

async function show(body: string): Promise<Page> {
  const page = await h.newPage();
  await page.setContent(`<body style="margin:0">${body}</body>`);
  return page;
}

/** Whether the first element of the selector is wholly covered. */
async function isCovered(page: Page, selector: string, boxes: readonly Box[]): Promise<boolean> {
  const at = await page.locator(selector).first().boundingBox();
  if (!at) throw new Error(`no ${selector}`);
  return boxes.some(
    (b) =>
      b.x <= at.x + 1 &&
      b.y <= at.y + 1 &&
      b.x + b.w >= at.x + at.width - 1 &&
      b.y + b.h >= at.y + at.height - 1,
  );
}

describe("what is covered in a picture", () => {
  it("a value spread over elements, captions, chosen options, filled fields; nothing else", async () => {
    const page = await show(`
      <p><i id="a">ADA</i> <b id="b">Lovelace</b> <u id="c">Countess</u></p>
      <input id="d" type="button" value="Not Ada Lovelace?"> <input id="e" value="Bob">
      <input id="f" placeholder="4242 4242 4242 4242"> <input id="g" placeholder="Search">
      <select id="s"><option>S<option selected>XL</select> <select id="t"><option>Red</select>
      <div contenteditable id="i" style="display:inline">Dear Ada Lovelace</div>`);
    const boxes = privateBoxes(await collectShown(page), mask);
    const covered: string[] = [];
    for (const id of ["a", "b", "c", "d", "e", "f", "g", "s", "t", "i"]) {
      if (await isCovered(page, `#${id}`, boxes)) covered.push(id);
    }
    expect(covered.join("")).toBe("abdefsi");
  });

  it("a frame as a whole when it is turned or does not answer", async () => {
    const page = await show(`
      <iframe id="ok" srcdoc="<p>Hello</p>"></iframe>
      <iframe id="turned" style="transform:scale(.8)" srcdoc="<p>Hello</p>"></iframe>`);
    await page.frames()[2]?.waitForLoadState();
    const boxes = privateBoxes(await collectShown(page), mask);
    expect(await isCovered(page, "#turned", boxes)).toBe(true);
    expect(await isCovered(page, "#ok", boxes)).toBe(false);
    const busy = { ...frameless(page), mainFrame: () => silentFrame(page) };
    const silent = privateBoxes(await collectShown(busy), mask);
    expect(await isCovered(page, "#ok", silent)).toBe(true);
  });

  it("names drawings and closed components as places nobody can read", async () => {
    const page = await show(
      `<canvas id="c" width="50" height="50"></canvas><x-open style="display:block">Text</x-open>
       <x-shut style="display:block;height:30px"></x-shut>`,
    );
    const boxes = opaqueBoxes(await collectShown(page));
    expect(boxes).toHaveLength(2);
    expect(await isCovered(page, "canvas", boxes)).toBe(true);
    expect(await isCovered(page, "x-shut", boxes)).toBe(true);
  });
});

const frameless = (page: Page) => ({
  url: () => page.url(),
  title: () => page.title(),
  evaluate: (script: string) => page.evaluate(script),
  screenshot: () => page.screenshot(),
});

/** The page's first frame, whose document never answers. */
function silentFrame(page: Page) {
  const [frame] = page.mainFrame().childFrames();
  if (!frame) throw new Error("no frame");
  const silent = {
    evaluate: () => new Promise<unknown>(() => undefined),
    childFrames: () => [],
    frameElement: () => frame.frameElement(),
  };
  return { ...silent, childFrames: () => [silent] };
}

describe("a picture nobody can vouch for", () => {
  it("is not sent, and the log says so", async () => {
    const page = await show("<p>Ada Lovelace</p>");
    const logs: string[] = [];
    const session = new VisionSession({
      load: async () => new VisionPerceiver({ detect: async () => [] }),
      logger: { warn: (message) => void logs.push(message) },
    });
    session.protect(mask);
    let looks = 0;
    const failing = {
      ...frameless(page),
      evaluate: async (script: string) => {
        if (script.includes("selectedOptions") && looks++ === 0) throw new Error("navigating");
        return page.evaluate(script);
      },
    };
    const frame = await session.capture(failing, new AbortController().signal);
    if (!frame) throw new Error("no frame");
    expect(await session.pictureFor(frame, [])).toBeUndefined();
    expect(logs.join()).toContain("no picture sent");
    const good = await session.capture(page, new AbortController().signal);
    expect(good && (await session.pictureFor(good, []))).toBeDefined();
  });
});

describe("the time it takes", () => {
  it("is small next to the detector", async () => {
    const page = await h.newPage();
    await page.goto(`${h.server.baseUrl}/list-300.html`);
    const timed = async (work: () => Promise<unknown>): Promise<number> => {
      const runs: number[] = [];
      for (let i = 0; i < 15; i++) {
        const started = performance.now();
        await work();
        runs.push(performance.now() - started);
      }
      return runs.sort((a, b) => a - b)[7] ?? 0;
    };
    const looking = 2 * (await timed(() => collectShown(page)));
    const session = new VisionSession({
      load: async () => new VisionPerceiver({ detect: async () => [] }),
    });
    session.protect(mask);
    const frame = await session.capture(page, new AbortController().signal);
    if (!frame) throw new Error("no frame");
    const painting = await timed(() => session.pictureFor(frame, []));
    const text = "Some words of a page with Ada Lovelace in it. ".repeat(65);
    const candidates = Array.from({ length: 300 }, (_, i) => `role=link[name="Article ${i}"s]`);
    const masking = await timed(async () => [text, ...candidates].map((t) => mask.text(t)));
    process.stdout.write(
      `private values: looking ${looking.toFixed(1)} ms, painting ${painting.toFixed(1)} ms per ` +
        `picture; masking a large request ${masking.toFixed(2)} ms\n`,
    );
    expect(looking + painting).toBeLessThan(1_000);
    expect(masking).toBeLessThan(50);
  }, 30_000);
});
