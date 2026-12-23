import type { Locator, Page } from "playwright";
import { DomPerceiver, findTagged } from "@desirepath/perception";

/** How long a stored locator may take once neither the tag nor a fresh look found the element. */
const FALLBACK_MS = 1000;

export type Target = { target: Locator; timeout: number };

export type TargetStep = { locator: string; elementId?: string };

/**
 * The live element of a step. In order: the element perception tagged; the one a fresh look finds
 * under the same locator (Playwright's own role names include CSS icon glyphs, ours do not); and
 * only then the locator itself, briefly.
 */
export async function resolveTarget(
  page: Page,
  step: TargetStep,
  limits: { timeoutMs: number; signal: AbortSignal },
): Promise<Target> {
  const { locator } = step;
  // A press candidate is its field's id plus a suffix.
  const id = step.elementId?.split(":")[0];
  const tagged = id === undefined ? undefined : await findTagged(page, locator, id);
  if (tagged) return { target: tagged, timeout: limits.timeoutMs };
  const seen = await new DomPerceiver().perceive(page, limits.signal);
  const match = seen.find((c) => c.locator === locator);
  const found = match ? await findTagged(page, locator, match.id) : undefined;
  if (found) return { target: found, timeout: limits.timeoutMs };
  return { target: page.locator(locator), timeout: Math.min(limits.timeoutMs, FALLBACK_MS) };
}
