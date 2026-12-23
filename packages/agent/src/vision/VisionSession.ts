import type { Candidate, MarkedScreenshot, PageHandle } from "@desirepath/core";
import { OperationAbortedError } from "@desirepath/core";
import { type Logger, silentLogger } from "@desirepath/decision";
import type { TextReader, VisionCapture, VisionPerceiver } from "@desirepath/vision";
import type { ValueMask } from "../script/ValueMask.js";
import { loadVisionPerceiver } from "./loadVision.js";
import { type Seen, opaqueBoxes, privateBoxes, readsValue, watched } from "./PrivateCover.js";
import { TextScan } from "./TextScan.js";

/** One vision capture: numbered candidates, the set-of-marks screenshot, and the raw pixels behind it. */
export type VisionFrame = VisionCapture;

export type VisionSessionOptions = {
  logger?: Logger;
  /** ONNX model path override (see loadVisionPerceiver). */
  modelPath?: string;
  /** Replaces the default lazy loader (tests inject a fake detector here). */
  load?: () => Promise<VisionPerceiver | undefined>;
  /**
   * Loads the OCR that reads the text of visual candidates (loadTextReader, or a fake in tests).
   * Absent = no OCR: visual candidates carry no text. Loading may resolve undefined (model missing).
   */
  reader?: () => Promise<TextReader | undefined>;
};

/**
 * Shared rung-4 state: lazily loaded detector (disabled, not crashing, when unavailable), the page
 * most recently perceived, and the latest frame, so the state observer and the vision rung work on
 * the same capture instead of running the detector twice per step.
 */
export class VisionSession {
  private readonly logger: Logger;
  private readonly load: () => Promise<VisionPerceiver | undefined>;
  private perceiver: Promise<VisionPerceiver | undefined> | undefined;
  private page: PageHandle | undefined;
  private latest: VisionFrame | undefined;
  private readonly scan: TextScan;
  /** Ids of the latest frame's candidates OCR already looked at. */
  private scanned = new Set<string>();
  /** The values no picture may show; absent when there are none. */
  private mask: ValueMask | undefined;
  /** What the page said about the latest frame's picture. */
  private seen: Seen;

  constructor(options: VisionSessionOptions = {}) {
    this.logger = options.logger ?? silentLogger;
    this.load =
      options.load ??
      (() => loadVisionPerceiver({ modelPath: options.modelPath, logger: this.logger }));
    this.scan = new TextScan(options.reader, this.logger);
  }

  /** Called at the start of a run: whose values must not leave the machine in a picture. */
  protect(mask: ValueMask): void {
    this.mask = mask.empty ? undefined : mask;
    this.discard();
  }

  /**
   * The given candidates with the text OCR read in their boxes (visual ones only, each read once
   * per frame; the cached frame learns it too). Unchanged when OCR is off, failed or found nothing.
   */
  async readText(candidates: readonly Candidate[], signal: AbortSignal): Promise<Candidate[]> {
    const frame = this.latest;
    if (!frame || !this.scan.enabled) return [...candidates];
    const fresh = candidates.filter((c) => c.source === "vision" && !this.scanned.has(c.id));
    const found = await this.scan.read(frame, fresh, signal);
    for (const c of fresh) this.scanned.add(c.id);
    if (found.size > 0 && this.latest === frame) {
      const withText = (c: Candidate): Candidate => {
        const visibleText = found.get(c.id);
        return visibleText ? { ...c, visibleText } : c;
      };
      this.latest = { ...frame, candidates: frame.candidates.map(withText) };
    }
    const known = new Map((this.latest?.candidates ?? []).map((c) => [c.id, c.visibleText]));
    return candidates.map((c) => {
      const visibleText = c.visibleText ?? (c.source === "vision" ? known.get(c.id) : undefined);
      return visibleText ? { ...c, visibleText } : c;
    });
  }

  /** The frame captured for the current page state, if the last perception used vision. */
  cached(): VisionFrame | undefined {
    return this.latest;
  }

  /** Whole-screenshot signature of the latest frame (undefined when the page was perceived by DOM). */
  frameSignature(): string | undefined {
    return this.latest?.frame;
  }

  /**
   * The picture of the frame as a model may see it, marked for exactly `candidates` (numbered 1..n in
   * that order), with every place black that shows or may show a value. Undefined when it is not known
   * what the picture shows. The cached frame is untouched.
   */
  async pictureFor(
    frame: VisionFrame,
    candidates: readonly Candidate[],
  ): Promise<MarkedScreenshot | undefined> {
    const perceiver = await this.perceiver;
    if (!this.mask) {
      const marked =
        candidates.map((c) => c.id).join() === frame.candidates.map((c) => c.id).join();
      return marked || !perceiver ? frame.screenshot : perceiver.remark(frame.source, candidates);
    }
    const cover = await this.coverFor(this.mask, candidates);
    if (!perceiver || !cover) {
      this.logger.warn("no picture sent: it could show the value of a variable");
      return undefined;
    }
    return perceiver.remark(frame.source, candidates, cover);
  }

  /**
   * Drawings and closed components are sent only when the local OCR has read the boxes in them: without
   * them the vision rung would have nothing to do, and unread they may show anything.
   */
  private async coverFor(mask: ValueMask, candidates: readonly Candidate[]) {
    if (!this.seen) return undefined;
    const opaque = opaqueBoxes(this.seen);
    const checked = await this.scan.works();
    if (opaque.length > 0) {
      const what = checked ? "sent, checked by OCR only" : "covered, there is no OCR to check them";
      this.logger.warn(`drawn areas in the picture: ${what}`, { areas: opaque.length });
    }
    const read = [...candidates, ...(this.latest?.candidates ?? [])];
    return [
      ...privateBoxes(this.seen, mask),
      ...(checked ? [] : opaque),
      ...read.filter((c) => readsValue(c, mask)).map((c) => c.box),
    ];
  }

  /** Forget the cached frame (the page changed and DOM perception works again). */
  discard(): void {
    this.latest = undefined;
    this.scanned = new Set();
  }

  /** The page perception works on, so that the vision rung can look at it although the DOM was enough. */
  remember(page: PageHandle): void {
    this.page = page;
  }

  /** Remembers the page and captures it; undefined when vision is unavailable or failed. */
  async capture(page: PageHandle, signal: AbortSignal): Promise<VisionFrame | undefined> {
    this.remember(page);
    return this.recapture(signal);
  }

  /** Captures the page seen last (for the rung when DOM candidates exist but were not enough). */
  async recapture(signal: AbortSignal): Promise<VisionFrame | undefined> {
    this.perceiver ??= this.load();
    const perceiver = await this.perceiver;
    if (!perceiver || !this.page) return undefined;
    try {
      this.seen = undefined;
      const page = this.mask ? watched(this.page, (seen) => void (this.seen = seen)) : this.page;
      this.latest = await perceiver.perceiveMarked(page, signal);
      this.scanned = new Set();
      return this.latest;
    } catch (error) {
      if (signal.aborted)
        throw new OperationAbortedError("Vision perception aborted", { cause: error });
      this.logger.warn("vision perception failed", { error: String(error) });
      this.latest = undefined;
      this.scanned = new Set();
      return undefined;
    }
  }
}
