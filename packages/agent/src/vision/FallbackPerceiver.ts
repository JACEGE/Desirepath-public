import type { Box, Candidate, PageHandle, Perceiver } from "@desirepath/core";
import { blindRegions, probeBlindSpots } from "@desirepath/perception";
import { uncoveredVisual } from "./uncovered.js";
import type { VisionSession } from "./VisionSession.js";

/**
 * Hybrid perception settings. `auto`: the detector only runs when the page has a blind spot (frame,
 * canvas, custom element, pointer-only element without a DOM candidate) and only boxes inside one
 * are added. `always`: detector on every augmented state, every uncovered box is added (noisy, for
 * measuring). `off`: DOM first, vision only when the DOM is empty.
 */
export type HybridOptions = { mode: "auto" | "always" | "off"; maxExtras: number };

const OFF: HybridOptions = { mode: "off", maxExtras: 0 };

/**
 * DOM perception first; when the DOM yields no candidates at all (canvas, remote desktop) the page
 * is perceived visually instead: UI-DETR boxes as `xy=` candidates named by region signature.
 * `augment` additionally adds the visual candidates DOM perception cannot see to a non-empty DOM
 * list (docs/decisions/007-hybrid-perception.md). Without a usable detector both return the DOM
 * result, so vision stays optional.
 */
export class FallbackPerceiver implements Perceiver {
  constructor(
    private readonly dom: Perceiver,
    private readonly session: VisionSession,
    private readonly hybrid: HybridOptions = OFF,
  ) {}

  /** Pixel signature of the latest visual perception; undefined when the DOM was used. */
  frameSignature(): string | undefined {
    return this.session.frameSignature();
  }

  async perceive(page: PageHandle, signal: AbortSignal): Promise<Candidate[]> {
    const candidates = await this.dom.perceive(page, signal);
    if (candidates.length > 0) {
      this.session.remember(page);
      this.session.discard();
      return candidates;
    }
    const frame = await this.session.capture(page, signal);
    return frame ? this.session.readText(frame.candidates, signal) : candidates;
  }

  /** Whether `augment` has a reason to look: cheap, asks the page only, never the detector. */
  async hasBlindSpots(page: PageHandle, candidates: readonly Candidate[]): Promise<boolean> {
    const dom = candidates.filter((c) => c.source === "dom");
    if (this.hybrid.mode === "off" || dom.length === 0) return false;
    return (await this.regions(page, dom)).length > 0;
  }

  private async regions(page: PageHandle, dom: readonly Candidate[]): Promise<Box[]> {
    return blindRegions(await probeBlindSpots(page), dom);
  }

  /** DOM candidates plus the uncovered visual ones; the input itself when there is nothing to add. */
  async augment(
    page: PageHandle,
    candidates: readonly Candidate[],
    signal: AbortSignal,
  ): Promise<readonly Candidate[]> {
    const dom = candidates.filter((c) => c.source === "dom");
    if (this.hybrid.mode === "off" || dom.length === 0) return candidates;
    let regions: Box[] | undefined;
    if (this.hybrid.mode === "auto") {
      regions = await this.regions(page, dom);
      if (regions.length === 0) return candidates;
    }
    const frame = await this.session.capture(page, signal);
    const found = uncoveredVisual(frame?.candidates ?? [], dom, regions);
    const extras = await this.session.readText(found.slice(0, this.hybrid.maxExtras), signal);
    if (extras.length === 0) {
      this.session.discard();
      return candidates;
    }
    return [...candidates, ...extras];
  }
}
