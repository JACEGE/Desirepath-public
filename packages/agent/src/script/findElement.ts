import type { ElementHandle, FrameLocator, Locator, Page } from "playwright";
import type { ScriptPointer, ScriptText } from "@desirepath/core";
import { ScriptError } from "./ScriptError.js";
import type { ValueMask } from "./ValueMask.js";

const SHOWN_MATCHES = 5;
const SHOWN_TEXT = 60;

export type ValueOf = (text: ScriptText) => string;

function onElement(scope: Page | FrameLocator | Locator): Locator {
  if ("filter" in scope) return scope;
  throw new ScriptError("this part of the line needs an element before it");
}

const visibleOnly = (locator: Locator): Locator => locator.filter({ visible: true });

function follow(
  scope: Page | FrameLocator | Locator,
  part: ScriptPointer,
  valueOf: ValueOf,
): FrameLocator | Locator {
  switch (part.by) {
    case "role": {
      const role = part.role as Parameters<Page["getByRole"]>[0];
      const name = part.name && { name: valueOf(part.name), exact: part.exact };
      return scope.getByRole(role, name);
    }
    case "label":
      return scope.getByLabel(valueOf(part.value), { exact: part.exact });
    case "placeholder":
      return scope.getByPlaceholder(valueOf(part.value), { exact: part.exact });
    case "text":
      return scope.getByText(valueOf(part.value), { exact: part.exact });
    // The prefix keeps Playwright from guessing another selector engine.
    case "css":
      return scope.locator(`css=${part.selector}`);
    case "frame":
      return scope.frameLocator(`css=${part.selector}`);
    case "containing":
      return onElement(scope).filter({ hasText: valueOf(part.value) });
    case "nth":
      return visibleOnly(onElement(scope)).nth(part.index);
  }
}

/** The Playwright locator of a pointer; without parts (or right inside a frame) the whole document. */
export function locatorOf(page: Page, at: readonly ScriptPointer[], valueOf: ValueOf): Locator {
  let scope: Page | FrameLocator | Locator = page;
  for (const part of at) scope = follow(scope, part, valueOf);
  return "filter" in scope ? scope : scope.locator("css=body");
}

async function describe(matches: Locator, mask: ValueMask): Promise<string> {
  const all = await matches.all();
  const texts = await Promise.all(
    all.slice(0, SHOWN_MATCHES).map(async (match, i) => {
      const text = await match.innerText({ timeout: 500 }).catch(() => "");
      const short = mask.text(text).replace(/\s+/g, " ").trim().slice(0, SHOWN_TEXT);
      return `nth(${i}) ${JSON.stringify(short)}`;
    }),
  );
  return texts.join(", ");
}

/** Waits until something visible matches; returns the visible matches. */
export async function waitForMatch(locator: Locator, timeoutMs: number): Promise<Locator> {
  const visible = visibleOnly(locator);
  try {
    await visible.first().waitFor({ state: "visible", timeout: timeoutMs });
    return visible;
  } catch (error) {
    if (!(error instanceof Error && error.name === "TimeoutError")) {
      throw new ScriptError("the selector is not valid, or the page changed while looking");
    }
    const hidden = await locator.count().catch(() => 0);
    throw new ScriptError(
      hidden > 0 ? `${hidden} elements match, but none is visible` : "no element matches",
    );
  }
}

/** The one visible element a pointer means. A handle: what gets judged is what gets clicked. */
export async function findOne(
  locator: Locator,
  timeoutMs: number,
  mask: ValueMask,
): Promise<ElementHandle> {
  const visible = await waitForMatch(locator, timeoutMs);
  const count = await visible.count();
  if (count > 1) {
    const matches = await describe(visible, mask);
    throw new ScriptError(`${count} visible elements match, say which one: ${matches}`);
  }
  const element = await visible.elementHandle({ timeout: timeoutMs }).catch(() => null);
  if (!element) throw new ScriptError("the element went away while the line ran");
  return element;
}
