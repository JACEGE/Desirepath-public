import type { BrowserContext, Page } from "playwright";
import { z } from "zod";

/** Read-only probes of browser state used by SideEffectMonitor to diff before/after a step. */

const StorageSnapshotSchema = z.object({
  origin: z.string(),
  local: z.record(z.string(), z.string()),
  session: z.record(z.string(), z.string()),
});
export type StorageSnapshot = z.infer<typeof StorageSnapshotSchema>;

const SUBMIT_COUNT_KEY = "__desirepathSubmits";
const INSTALL_SUBMIT_LISTENER = `(() => {
  window.${SUBMIT_COUNT_KEY} = 0;
  if (!window.__desirepathSubmitHook) {
    window.__desirepathSubmitHook = true;
    document.addEventListener("submit", () => { window.${SUBMIT_COUNT_KEY} += 1; }, true);
  }
})()`;
const READ_SUBMIT_COUNT = `window.${SUBMIT_COUNT_KEY} ?? 0`;
const SNAPSHOT_STORAGE = `(() => {
  const dump = (s) => { const o = {}; for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k !== null) o[k] = s.getItem(k) ?? ""; } return o; };
  try { return { origin: location.origin, local: dump(localStorage), session: dump(sessionStorage) }; }
  catch { return { origin: location.origin, local: {}, session: {} }; }
})()`;

/** Order-independent digest of all cookies in the context (including values). */
export async function cookieDigest(context: BrowserContext): Promise<string> {
  const cookies = await context.cookies();
  return JSON.stringify(
    cookies
      .map((c) => `${c.domain}|${c.path}|${c.name}=${c.value}`)
      .sort((a, b) => a.localeCompare(b)),
  );
}

/** Null when the page cannot be evaluated (e.g. mid-navigation, opaque origin). */
export async function snapshotStorage(page: Page): Promise<StorageSnapshot | null> {
  try {
    return StorageSnapshotSchema.parse(await page.evaluate(SNAPSHOT_STORAGE));
  } catch {
    return null;
  }
}

/** Only same-origin snapshots are comparable; anything else counts as unchanged. */
export function storageDiffers(
  before: StorageSnapshot | null,
  after: StorageSnapshot | null,
): boolean {
  if (before === null || after === null || before.origin !== after.origin) return false;
  return (
    JSON.stringify([before.local, before.session]) !== JSON.stringify([after.local, after.session])
  );
}

/** Best effort: a page that is navigating away cannot be evaluated, and that is not an error here. */
export async function installSubmitListener(page: Page): Promise<void> {
  await page.evaluate(INSTALL_SUBMIT_LISTENER).catch(() => undefined);
}

/** Submits seen since installSubmitListener; 0 when the page was unloaded or evaluation failed. */
export async function readSubmitCount(page: Page): Promise<number> {
  const raw = await page.evaluate(READ_SUBMIT_COUNT).catch(() => 0);
  return z.number().catch(0).parse(raw);
}
