import type { Page } from "playwright";
import { type Limits, withLimits } from "./abort.js";
import type { NetworkWatch } from "./NetworkWatch.js";
import { type SettleOptions, waitForSettle } from "./settle.js";

/**
 * A client-side route change can leave the page quiet with the new URL and the old content while
 * the route's code or data is still loading. `markContent` before the action and `waitForContent`
 * after the normal settle close that gap.
 */

/** Upper bound for the wait: a request that never ends must not hold the step longer. */
const CAP_MS = 1500;
/** After the last load (or a URL change without any) this long is left for the page to render. */
export const RENDER_GRACE_MS = 100;

const MARK = `window.__desirepathText = document.body?.textContent;
window.__desirepathShown = document.body?.innerText;`;

/** Whether the page shows a line it did not show before. One that is only gone says nothing: a menu closes. */
const SHOWS_MORE = `(() => {
  const before = window.__desirepathShown;
  if (before === undefined || !document.body) return false;
  const isNew = (line) => line.trim() !== "" && !before.includes(line.trim());
  return document.body.innerText.split("\\n").some(isNew);
})()`;

/** Resolves once the text differs from the marked one; a new document has no mark and counts. */
const changedScript = `new Promise((resolve) => {
  const mark = window.__desirepathText;
  const changed = () => mark === undefined || document.body?.textContent !== mark;
  if (changed()) return resolve(true);
  const observer = new MutationObserver(() => { if (changed()) done(); });
  const done = () => { observer.disconnect(); resolve(true); };
  observer.observe(document, { subtree: true, childList: true, characterData: true });
  setTimeout(done, ${CAP_MS});
})`;

export async function markContent(page: Page): Promise<void> {
  await page.evaluate(MARK).catch(() => undefined);
}

/** Views that are all in the page and only shown or hidden: with nothing on its way, the new one is there. */
async function isShown(page: Page, network: NetworkWatch): Promise<boolean> {
  return !network.loading && (await page.evaluate(SHOWS_MORE).catch(() => false)) === true;
}

/**
 * Only when the action changed the URL or started loading something: waits for the first change of
 * the page's text or for those loads to finish, then settles again. Costs nothing otherwise.
 */
export async function waitForContent(
  args: { page: Page; options: SettleOptions; network: NetworkWatch; urlBefore: string },
  limits: Limits,
): Promise<void> {
  const { page, options, network, urlBefore } = args;
  network.freeze();
  if (!network.loading && page.url() === urlBefore) return;
  if (!(await isShown(page, network))) {
    // A rejected evaluate means the document was replaced: that is a change.
    const changed = page.evaluate(changedScript).catch(() => true);
    const first = Promise.race([changed, network.loaded(RENDER_GRACE_MS, CAP_MS)]);
    await withLimits(first, limits, "route change");
  }
  await waitForSettle({ page, options }, limits);
}
