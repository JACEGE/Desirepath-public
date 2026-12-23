import type { Page } from "playwright";
import { type Limits, withLimits } from "./abort.js";
import { REMEMBER_CONTENT, awaitContent } from "./contentSigns.js";

/** Longest wait for the content of one page. */
const CAP_MS = 3_000;
/** After so many waits for nothing the signs mean something else on this site. */
const MAX_IN_VAIN = 2;

/**
 * Waits while a page plainly has not built its content yet: a model asked then only sees the navigation. A
 * complete page costs one look; the waits in vain of a whole run are limited. Shared by the run's actors.
 */
export class ContentWait {
  private inVain = 0;

  /** Before an action: what the page shows now, to tell afterwards that it only lost content. */
  async remember(page: Page): Promise<void> {
    if (this.isUsed) await page.evaluate(REMEMBER_CONTENT).catch(() => undefined);
  }

  async wait(page: Page, limits: Limits): Promise<void> {
    if (this.isUsed) await withLimits(this.look(page), limits, "content");
  }

  private get isUsed(): boolean {
    return this.inVain < MAX_IN_VAIN;
  }

  private async look(page: Page): Promise<void> {
    const end = performance.now() + CAP_MS;
    for (;;) {
      const left = end - performance.now();
      if (left <= 0) break;
      const said = await page.evaluate(awaitContent(left)).catch(() => undefined);
      if (said === "there") return;
      if (said === "late" || page.isClosed()) break;
      // Undefined: the document was replaced meanwhile, so the new one is looked at.
      if (said === undefined) {
        await page.waitForLoadState("domcontentloaded", { timeout: left }).catch(() => undefined);
      }
    }
    this.inVain += 1;
  }
}
