import type { Candidate, PageHandle, Perceiver } from "@desirepath/core";
import type { VisionSession } from "./VisionSession.js";

/**
 * DOM perception first; when the DOM yields no candidates at all (canvas, remote desktop) the page
 * is perceived visually instead: UI-DETR boxes as `xy=` candidates named by region signature.
 * Without a usable detector it returns the (empty) DOM result, so vision stays optional.
 */
export class FallbackPerceiver implements Perceiver {
  constructor(
    private readonly dom: Perceiver,
    private readonly session: VisionSession,
  ) {}

  /** Pixel signature of the latest visual perception; undefined when the DOM was used. */
  frameSignature(): string | undefined {
    return this.session.frameSignature();
  }

  async perceive(page: PageHandle, signal: AbortSignal): Promise<Candidate[]> {
    const candidates = await this.dom.perceive(page, signal);
    if (candidates.length > 0) {
      this.session.discard();
      return candidates;
    }
    const frame = await this.session.capture(page, signal);
    return frame?.candidates ?? candidates;
  }
}
