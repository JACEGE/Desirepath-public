import sharp from "sharp";
import { z } from "zod";
import {
  OperationAbortedError,
  type Candidate,
  type MarkedScreenshot,
  type PageHandle,
  type Perceiver,
} from "@desirepath/core";
import type { Detector } from "./Detector.js";
import { boxesToCandidates, type BoxesToCandidatesOptions } from "./boxesToCandidates.js";
import { markScreenshot } from "./markScreenshot.js";
import { nameRegions } from "./regionSignature.js";

const ViewportSchema = z.object({ w: z.number().positive(), h: z.number().positive() });

export type VisionPerceiverOptions = Omit<BoxesToCandidatesOptions, "viewport">;

/**
 * Rung-4 perceiver: viewport screenshot -> detector -> `xy=` candidates, each named
 * `region <signature>` (a coarse visual fingerprint of its box) so states and replay can key on it.
 */
export class VisionPerceiver implements Perceiver {
  constructor(
    private readonly detector: Detector,
    private readonly options: VisionPerceiverOptions = {},
  ) {}

  async perceive(page: PageHandle, signal: AbortSignal): Promise<Candidate[]> {
    return (await this.perceiveMarked(page, signal)).candidates;
  }

  /** Same as perceive, plus the numbered set-of-marks screenshot built from the same capture. */
  async perceiveMarked(
    page: PageHandle,
    signal: AbortSignal,
  ): Promise<{ candidates: Candidate[]; screenshot: MarkedScreenshot }> {
    const abort = () => new OperationAbortedError("Vision perception aborted");
    if (signal.aborted) throw abort();
    const png = await page.screenshot({ fullPage: false });
    if (signal.aborted) throw abort();
    const viewport = ViewportSchema.parse(
      await page.evaluate("({ w: window.innerWidth, h: window.innerHeight })"),
    );
    const { width } = await sharp(png).metadata();
    // Screenshot pixels per CSS pixel (device pixel ratio); boxes are converted to CSS px.
    const scale = width ? width / viewport.w : 1;
    const boxes = (await this.detector.detect(png, signal)).map((b) => ({
      ...b,
      x: b.x / scale,
      y: b.y / scale,
      w: b.w / scale,
      h: b.h / scale,
    }));
    if (signal.aborted) throw abort();
    const candidates = await nameRegions(
      png,
      boxesToCandidates(boxes, { ...this.options, viewport }),
      scale,
    );
    const screenshot = await markScreenshot(png, candidates, { scale });
    return { candidates, screenshot };
  }
}
