import { existsSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { describe, expect, it } from "vitest";
import { DEFAULT_MODEL_PATH, MODEL_ENV, UiDetrModel } from "./UiDetrModel.js";
import { VisionPerceiver } from "./VisionPerceiver.js";

const page = join(import.meta.dirname, "..", "..", "..", "fixtures", "pages", "canvas-editor.html");
const modelPath = process.env[MODEL_ENV] ?? DEFAULT_MODEL_PATH;

/** Centers of the canvas-editor.html controls (viewport px): swatches, tools, corner anchors, save. */
const CONTROLS = {
  "red swatch": [44, 44],
  "blue swatch": [44, 104],
  "green swatch": [44, 164],
  "rectangle tool": [44, 244],
  "ellipse tool": [44, 304],
  "corner A": [238, 108],
  "corner B": [658, 418],
  save: [44, 464],
} as const;

describe.skipIf(!existsSync(modelPath))("UI-DETR on the canvas fixture (needs ONNX model)", () => {
  it("detects every canvas toolbar icon and anchor, with stable region names", async () => {
    const browser = await chromium.launch();
    try {
      const tab = await (await browser.newContext()).newPage();
      await tab.goto(`file://${page}`);
      const perceiver = new VisionPerceiver(new UiDetrModel());
      const signal = new AbortController().signal;
      await perceiver.perceive(tab, signal); // warm-up: loads the ONNX session
      const started = performance.now();
      const { candidates } = await perceiver.perceiveMarked(tab, signal);
      process.stdout.write(
        `canvas-editor: ${candidates.length} candidates in ${Math.round(performance.now() - started)}ms\n`,
      );
      for (const [name, [cx, cy]] of Object.entries(CONTROLS)) {
        const hit = candidates.some(
          (c) =>
            cx >= c.box.x && cx <= c.box.x + c.box.w && cy >= c.box.y && cy <= c.box.y + c.box.h,
        );
        expect(hit, `${name} detected`).toBe(true);
      }
      const nested = candidates.filter((a) =>
        candidates.some(
          (b) =>
            b !== a &&
            a.box.x >= b.box.x &&
            a.box.y >= b.box.y &&
            a.box.x + a.box.w <= b.box.x + b.box.w &&
            a.box.y + a.box.h <= b.box.y + b.box.h,
        ),
      );
      expect(
        nested.map((c) => c.locator),
        "no mark stacked inside another",
      ).toEqual([]);
      expect(candidates.every((c) => /^region [a-p]{8}$/.test(c.name))).toBe(true);
      const again = await perceiver.perceive(tab, signal);
      expect(again.map((c) => `${c.locator} ${c.name}`)).toEqual(
        candidates.map((c) => `${c.locator} ${c.name}`),
      );
    } finally {
      await browser.close();
    }
  }, 60_000);
});
