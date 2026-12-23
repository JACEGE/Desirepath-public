import type { Locator, Page } from "playwright";
import { ENTER_FRAME } from "./frames.js";
import { ID_ATTRIBUTE } from "./rawCandidate.js";

/**
 * In-page: what a tagged element reads like. A node that a framework reused for other content no
 * longer reads the same as when it was tagged.
 */
export const SIGNATURE_FRAGMENT = String.raw`
function signatureOf(el) {
  return (el.getAttribute('aria-label') || '') + '|' + (el.getAttribute('href') || '') + '|' + (el.textContent || '').slice(0, 80);
}
`;

/**
 * True for exactly one element that still is what perception tagged. The expando is not copied
 * when a node is cloned, so a copy of the attribute alone never counts.
 */
const STILL_TAGGED = new Function(
  "elements",
  "id",
  `${SIGNATURE_FRAGMENT}
  return elements.length === 1 && elements[0].__desirepath === id + '|' + signatureOf(elements[0]);`,
) as (elements: unknown, id: string) => boolean;

/**
 * The element perception tagged as `id`, searched in the frame `locator` leads into; undefined
 * once it is gone or changed (re-render, newer snapshot).
 */
export async function findTagged(
  page: Page,
  locator: string,
  id: string,
): Promise<Locator | undefined> {
  const end = locator.lastIndexOf(ENTER_FRAME);
  const frame = end < 0 ? "" : locator.slice(0, end + ENTER_FRAME.length);
  const element = page.locator(`${frame}[${ID_ATTRIBUTE}=${JSON.stringify(id)}]`);
  return (await element.evaluateAll(STILL_TAGGED, id)) ? element : undefined;
}
