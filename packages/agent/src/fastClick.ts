import type { Locator } from "playwright";
import { REVEAL_PROBE, type Reveal, RevealSchema } from "@desirepath/perception";
import { ActionError } from "./ActionError.js";
import { coveredBy } from "./coveredBy.js";

/** Scrolls the element into view and says whether it can be acted on. Never throws (busy on error). */
export async function reveal(target: Locator, timeout: number): Promise<Reveal> {
  const state = await target.evaluate(REVEAL_PROBE, undefined, { timeout }).catch(() => "busy");
  return RevealSchema.catch("busy").parse(state);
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
