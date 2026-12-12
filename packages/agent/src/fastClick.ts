import type { Locator } from "playwright";

/**
 * Page-side check on the target element (`el`): true when it is safe to click without Playwright's
 * actionability polling (~30 ms of animation-frame "stable" checks per click). The element must be
 * enabled, non-empty, not animating, and the topmost thing at its centre.
 */
const CLICKABLE_NOW = `(el) => {
  if (el.disabled || el.getAttribute("aria-disabled") === "true") return false;
  el.scrollIntoView({ block: "nearest", inline: "nearest" });
  const box = el.getBoundingClientRect();
  if (box.width < 1 || box.height < 1) return false;
  if (el.getAnimations().some((a) => a.playState === "running")) return false;
  const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  return hit !== null && (el.contains(hit) || hit.contains(el));
}`;

/**
 * Clicks quickly when the element passes `clickableNow`; otherwise falls back to the full
 * Playwright click (waits until actionable, up to `timeout`). Replay already perceived the page a
 * few ms ago, so the usual case needs no second round of waiting.
 */
export async function clickFast(target: Locator, timeout: number): Promise<void> {
  const ready = await target.evaluate(CLICKABLE_NOW, undefined, { timeout }).catch(() => false);
  if (ready) await target.click({ force: true, timeout });
  else await target.click({ timeout });
}
