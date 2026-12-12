import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { DEFAULT_MODEL_PATH, MODEL_ENV, UiDetrModel } from "./UiDetrModel.js";

const dir = join(import.meta.dirname, "..", "..", "..", "fixtures", "screenshots");
const Truth = z.object({
  elements: z.array(
    z.object({ name: z.string(), x: z.number(), y: z.number(), w: z.number(), h: z.number() }),
  ),
});

const modelPath = process.env[MODEL_ENV] ?? DEFAULT_MODEL_PATH;

/** Runs whenever the ONNX file exists (no extra opt-in env var); skipped on machines without the model. */
describe.skipIf(!existsSync(modelPath))("UiDetrModel (needs ONNX model)", () => {
  const model = new UiDetrModel();
  const hits = { found: 0, total: 0 };

  for (const name of ["login", "form", "list-filter"]) {
    it(`detects expected elements on ${name}`, { timeout: 60_000 }, async () => {
      const png = new Uint8Array(readFileSync(join(dir, `${name}.png`)));
      const truth = Truth.parse(JSON.parse(readFileSync(join(dir, `${name}.json`), "utf8")));
      const t = performance.now();
      const boxes = await model.detect(png, new AbortController().signal);
      const ms = Math.round(performance.now() - t);
      const found = truth.elements.filter((g) =>
        boxes.some((b) => {
          const cx = b.x + b.w / 2;
          const cy = b.y + b.h / 2;
          return cx >= g.x && cx <= g.x + g.w && cy >= g.y && cy <= g.y + g.h;
        }),
      ).length;
      hits.found += found;
      hits.total += truth.elements.length;
      process.stdout.write(
        `${name}: ${boxes.length} boxes, recall ${found}/${truth.elements.length}, ${ms}ms\n`,
      );
      expect(boxes.length).toBeGreaterThan(0);
    });
  }

  it("overall recall >= 80%", () => {
    process.stdout.write(`overall recall ${hits.found}/${hits.total}\n`);
    expect(hits.found / hits.total).toBeGreaterThanOrEqual(0.8);
  });
});
