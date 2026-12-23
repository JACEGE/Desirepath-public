import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { Page } from "playwright";
import type { Logger } from "@desirepath/decision";
import type { ValueMask } from "./script/ValueMask.js";
import { type Seen, opaqueBoxes, privateBoxes, watched } from "./vision/PrivateCover.js";
import { COLLECT_LABELLED_BOXES, LabelledBoxesSchema } from "./datasetScript.js";

export type DatasetOptions = {
  enabled: boolean;
  /** Root folder; files go to <dir>/<runId>/step-NNN.{png,json}. */
  dir: string;
  runId: string;
  logger: Logger;
  /** Values the stored pictures must not show. */
  mask?: ValueMask;
};

/**
 * M8 data-collection hook (docs/roadmap.md): screenshot + labelled boxes per step, as training
 * data for the future layout/element detector. No-op unless enabled; never fails a run.
 */
export class DatasetRecorder {
  constructor(
    private readonly page: Page,
    private readonly options: DatasetOptions,
  ) {}

  /** Saves step-NNN.png and step-NNN.json; returns false when disabled or on error. */
  async capture(step: number): Promise<boolean> {
    if (!this.options.enabled) return false;
    try {
      const dir = join(this.options.dir, this.options.runId);
      await mkdir(dir, { recursive: true });
      const name = `step-${String(step).padStart(3, "0")}`;
      const boxes = LabelledBoxesSchema.parse(await this.page.evaluate(COLLECT_LABELLED_BOXES));
      const png = await this.picture();
      await writeFile(join(dir, `${name}.png`), png);
      await writeFile(join(dir, `${name}.json`), JSON.stringify(boxes, null, 2));
      return true;
    } catch (error) {
      this.options.logger.warn("dataset capture failed", { error: String(error) });
      return false;
    }
  }

  /** Painted over wherever a value is or may be: nobody can look at what a drawing shows. */
  private async picture(): Promise<Uint8Array> {
    const { mask } = this.options;
    if (!mask || mask.empty) return this.page.screenshot({ type: "png" });
    const looks: Seen[] = [];
    const png = await watched(this.page, (look) => looks.push(look)).screenshot();
    const [seen] = looks;
    if (!seen) throw new Error("the picture could show the value of a variable");
    const cover = [...privateBoxes(seen, mask), ...opaqueBoxes(seen)];
    const scale = z.number().parse(await this.page.evaluate("window.devicePixelRatio"));
    const { markScreenshot } = await import("@desirepath/vision");
    return (await markScreenshot(png, [], { cover, scale, maxEdge: Infinity })).png;
  }
}
