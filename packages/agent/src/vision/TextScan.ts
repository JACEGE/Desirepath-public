import type { Candidate } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import type { TextReader } from "@desirepath/vision";
import type { VisionFrame } from "./VisionSession.js";

/** Most regions read per frame; a page with more boxes than this is not made of captions anyway. */
const MAX_REGIONS = 30;

/**
 * Optional local OCR of the visual candidates that are actually offered. The reader is loaded on
 * first use; when it cannot be (model file missing) one warning is logged and nothing is read,
 * which leaves every candidate as it was (docs/decisions/009-ocr-visual-text.md).
 */
export class TextScan {
  private reader: Promise<TextReader | undefined> | undefined;

  constructor(
    private readonly load: (() => Promise<TextReader | undefined>) | undefined,
    private readonly logger: Logger,
  ) {}

  get enabled(): boolean {
    return this.load !== undefined;
  }

  /** Whether the reader has really been reading: loaded, and not failed since. */
  async works(): Promise<boolean> {
    return (await this.reader) !== undefined;
  }

  /** Visible text per candidate id for the given visual candidates (empty when OCR is off or failed). */
  async read(
    frame: VisionFrame,
    candidates: readonly Candidate[],
    signal: AbortSignal,
  ): Promise<Map<string, NonNullable<Candidate["visibleText"]>>> {
    const found = new Map<string, NonNullable<Candidate["visibleText"]>>();
    const todo = candidates.filter((c) => c.source === "vision").slice(0, MAX_REGIONS);
    if (!this.load || todo.length === 0) return found;
    this.reader ??= this.load();
    const reader = await this.reader;
    if (!reader) return found;
    const { scale, png } = frame.source;
    const boxes = todo.map((c) => ({
      x: c.box.x * scale,
      y: c.box.y * scale,
      w: c.box.w * scale,
      h: c.box.h * scale,
    }));
    try {
      const read = await reader.read(png, boxes, signal);
      todo.forEach((c, i) => {
        const r = read[i];
        if (r && r.text !== "") found.set(c.id, { text: r.text, confidence: r.confidence });
      });
    } catch (error) {
      if (signal.aborted) throw error;
      this.logger.warn("OCR failed, reading no text", { error: String(error) });
      this.reader = Promise.resolve(undefined);
    }
    return found;
  }
}
