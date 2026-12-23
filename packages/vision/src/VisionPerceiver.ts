import sharp from "sharp";
import { z } from "zod";
import {
  OperationAbortedError,
  type Box,
  type Candidate,
  type MarkedScreenshot,
  type PageHandle,
  type Perceiver,
} from "@desirepath/core";
import type { Detector } from "./Detector.js";
import { boxesToCandidates, type BoxesToCandidatesOptions } from "./boxesToCandidates.js";
import { markScreenshot } from "./markScreenshot.js";
import { frameSignature, nameRegions } from "./regionSignature.js";

const ViewportSchema = z.object({ w: z.number().positive(), h: z.number().positive() });

export type VisionPerceiverOptions = Omit<BoxesToCandidatesOptions, "viewport">;

/** The unmarked capture a frame was built from, so marks can be redrawn for a subset of candidates. */
export type VisionSource = { png: Uint8Array; scale: number };

export type VisionCapture = {
  candidates: Candidate[];
  screenshot: MarkedScreenshot;
  source: VisionSource;
  /** Whole-screenshot signature: changes whenever visible pixels change (see frameSignature). */
  frame: string;
};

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
  async perceiveMarked(page: PageHandle, signal: AbortSignal): Promise<VisionCapture> {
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
    return { candidates, screenshot, source: { png, scale }, frame: await frameSignature(png) };
  }

  /**
   * Redraws the marks for exactly `candidates` (numbered 1..n in this order) on the same capture, over
   * the areas in `cover` painted black.
   */
  remark(
    source: VisionSource,
    candidates: readonly Candidate[],
    cover: readonly Box[] = [],
  ): Promise<MarkedScreenshot> {
    return markScreenshot(source.png, candidates, { scale: source.scale, cover });
  }
}
