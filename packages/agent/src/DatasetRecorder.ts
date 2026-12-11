import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "playwright";
import type { Logger } from "@desirepath/decision";
import { COLLECT_LABELLED_BOXES, LabelledBoxesSchema } from "./datasetScript.js";

export type DatasetOptions = {
  enabled: boolean;
  /** Root folder; files go to <dir>/<runId>/step-NNN.{png,json}. */
  dir: string;
  runId: string;
  logger: Logger;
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
      const png = await this.page.screenshot({ type: "png" });
      await writeFile(join(dir, `${name}.png`), png);
      await writeFile(join(dir, `${name}.json`), JSON.stringify(boxes, null, 2));
      return true;
    } catch (error) {
      this.options.logger.warn("dataset capture failed", { error: String(error) });
      return false;
    }
  }
}
