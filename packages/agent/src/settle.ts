import type { Frame, Page } from "playwright";
import { type Limits, withLimits } from "./abort.js";
import type { NetworkWatch } from "./NetworkWatch.js";

export type SettleOptions = {
  /** The DOM counts as settled after this long without mutations. */
  quietMs: number;
  /** Upper bound for the DOM-quiet wait (a page that never stops mutating is accepted after this). */
  maxQuietMs: number;
};

export const DEFAULT_SETTLE: SettleOptions = { quietMs: 10, maxQuietMs: 1_500 };

const quietScript = (quietMs: number, maxMs: number): string => `new Promise((resolve) => {
  let timer;
  const done = () => { observer.disconnect(); resolve(true); };
  const observer = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(done, ${quietMs}); });
  observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  timer = setTimeout(done, ${quietMs});
  setTimeout(done, ${maxMs});
})`;

/**
 * Adaptive settle after an action: wait for the load event, for in-flight non-GET requests, then for
 * the DOM to be mutation-free for `quietMs` (capped at `maxQuietMs`). Fast pages pay ~quietMs, slow
 * ones as long as they need. Best effort: never throws on page errors, only on abort/timeout.
 */
export async function waitForSettle(
  args: { page: Page | Frame; options?: SettleOptions; network?: NetworkWatch },
  limits: Limits,
): Promise<void> {
  const { page, network, options = DEFAULT_SETTLE } = args;
  const budget = limits.timeoutMs;
  const work = async (): Promise<void> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      await page.waitForLoadState("load", { timeout: budget }).catch(() => undefined);
      await network?.idle(limits).catch(() => undefined);
      const quiet = await page
        .evaluate(quietScript(options.quietMs, Math.min(options.maxQuietMs, budget)))
        .then(() => true)
        .catch(() => false);
      if (quiet) return;
    }
  };
  await withLimits(work(), limits, "settle");
}
