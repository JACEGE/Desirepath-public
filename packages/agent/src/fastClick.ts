import type { Locator } from "playwright";
import { ActionError } from "./ActionError.js";
import { coveredBy } from "./coveredBy.js";

/** What `reveal` found after scrolling the element into view. */
export type Reveal = "ok" | "covered" | "busy" | "label";

/**
 * Page-side step on the target element (`el`): scroll it into view (only when it is not fully
 * inside the viewport; a scroll container scrolls too), then report whether it can be acted on
 * right away. "ok" = enabled, non-empty, not animating and the topmost thing at its centre,
 * "covered" = something else is on top of it once scrolled in, "busy" = not ready yet (disabled,
 * empty box, animating). "label" = a checkbox or radio that cannot be hit itself but has a visible
 * label, which is what the user clicks.
 */
const REVEAL_BODY = `
  const view = el.getBoundingClientRect();
  const inside = view.top >= 0 && view.left >= 0 && view.bottom <= innerHeight && view.right <= innerWidth;
  const where = inside ? "nearest" : "center";
  el.scrollIntoView({ block: where, inline: where, behavior: "instant" });
  if (el.disabled || el.getAttribute("aria-disabled") === "true") return "busy";
  const box = el.getBoundingClientRect();
  const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  if ((el.type === "checkbox" || el.type === "radio") && (hit !== el || box.width < 1)) {
    const drawn = el.labels && el.labels[0];
    if (drawn && drawn.checkVisibility({ visibilityProperty: true })) return "label";
  }
  if (box.width < 1 || box.height < 1) return "busy";
  const label = hit && hit.closest("label");
  const mine = hit !== null && (el.contains(hit) || hit.contains(el) || (label && el.labels && [...el.labels].includes(label)));
  if (!mine) return "covered";
  return el.getAnimations().some((a) => a.playState === "running") ? "busy" : "ok";
`;

/**
 * Playwright only calls a real function in the page (a string is evaluated as an expression and a
 * function value comes back as undefined), and this package has no DOM types to write one in.
 */
const REVEAL_SCRIPT = new Function("el", REVEAL_BODY) as (el: unknown) => Reveal;

/** Scrolls the element into view and says whether it can be acted on. Never throws (busy on error). */
export async function reveal(target: Locator, timeout: number): Promise<Reveal> {
  const state = await target.evaluate(REVEAL_SCRIPT, undefined, { timeout }).catch(() => "busy");
  return state === "ok" || state === "covered" || state === "label" ? state : "busy";
}

/** How long a covered element is given to uncover itself (a closing spinner) before the step fails. */
const COVERED_WAIT_MS = 1500;
/** Of an action's time: the rest is left to find out why the click did not go through. */
const PATIENT_SHARE = 0.85;

/**
 * Clicks quickly when the element is revealed and ready (skips Playwright's ~30 ms of actionability
 * polling); otherwise falls back to the full Playwright click (waits until actionable, up to
 * `timeout`, but only briefly for an element that is still covered once scrolled into view).
 */
export async function clickFast(
  target: Locator,
  timeout: number,
  options: { framed?: boolean } = {},
): Promise<void> {
  try {
    await clickWhenReady(target, timeout, options);
  } catch (error) {
    const covered = await coveredBy(target);
    throw covered === undefined ? error : new ActionError(covered);
  }
}

async function clickWhenReady(
  target: Locator,
  timeout: number,
  options: { framed?: boolean },
): Promise<void> {
  const state = await reveal(target, timeout);
  if (state === "label") return clickLabel(target, timeout);
  // In a frame the fast path cannot see what the parent document puts over it; Playwright can.
  if (state === "ok" && !options.framed) await target.click({ force: true, timeout });
  else
    await target.click({
      timeout: state === "covered" ? Math.min(timeout, COVERED_WAIT_MS) : timeout * PATIENT_SHARE,
    });
}

const LABEL_SCRIPT = new Function("el", "return el.labels[0]") as (el: unknown) => unknown;

async function clickLabel(target: Locator, timeout: number): Promise<void> {
  const handle = await target.evaluateHandle(LABEL_SCRIPT, undefined, { timeout });
  const label = handle.asElement();
  if (!label) throw new Error("the checkbox lost its label");
  await label.click({ timeout });
}

/** Scrolls an input into view for typing; a covered one fails fast (a user could not reach it). */
export async function revealForInput(target: Locator, timeout: number): Promise<void> {
  if ((await reveal(target, timeout)) === "covered") {
    throw new ActionError((await coveredBy(target)) ?? "is covered by something else");
  }
}
