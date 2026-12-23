import type { ElementHandle, Locator, Page } from "playwright";
import { COVER_PROBE, CoverSchema } from "@desirepath/perception";
import { pageText } from "./pageText.js";

const MAX_NAME = 80;
const LOOK_MS = 500;

/** The iframe of the top document that leads to the element's frame, if it is in one. */
async function outerFrame(element: ElementHandle): Promise<ElementHandle | undefined> {
  let frame = await element.ownerFrame();
  while (frame?.parentFrame()?.parentFrame()) frame = frame.parentFrame();
  return frame?.parentFrame() ? frame.frameElement() : undefined;
}

async function probe(element: ElementHandle) {
  const here = CoverSchema.parse(await element.evaluate(COVER_PROBE, null));
  if (here) return here;
  // What the page puts over its iframe is not in the iframe's document.
  const [outer, box] = [await outerFrame(element), await element.boundingBox()];
  if (!outer || !box) return null;
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  return CoverSchema.parse(await outer.evaluate(COVER_PROBE, middle));
}

/** `is covered by dialog "Newsletter"`, or undefined when nothing lies over it. Not masked yet. */
export async function coverOf(element: ElementHandle): Promise<string | undefined> {
  const cover = await probe(element).catch(() => null);
  if (!cover) return undefined;
  const named = cover.name === "" ? cover.role : `${cover.role} "${cover.name}"`;
  return `is covered by ${pageText(named, MAX_NAME)}`;
}

export async function coveredBy(target: Locator): Promise<string | undefined> {
  const element = await target.elementHandle({ timeout: LOOK_MS }).catch(() => null);
  return element ? coverOf(element) : undefined;
}

/** An element a plan names: by the locator it had when it was still listed, else by kind of step and name. */
export type HiddenElement = {
  kind: "click" | "fill" | "select" | "press";
  name: string;
  locator?: string | undefined;
};

const CLICKED = ["button", "link", "tab", "menuitem", "checkbox", "radio", "switch"] as const;
const TYPED = ["textbox", "searchbox", "combobox", "spinbutton"] as const;

/** The one rendered element that is meant; undefined when there is none or several. */
export async function findHidden(page: Page, element: HiddenElement): Promise<Locator | undefined> {
  const { kind, name, locator } = element;
  if (locator?.startsWith("xy=")) return undefined;
  const [first, ...others] = (kind === "click" ? CLICKED : TYPED).map((r) =>
    page.getByRole(r, { name }),
  );
  const named = others.reduce<Locator | undefined>((all, next) => all?.or(next), first);
  const target = locator === undefined ? named : page.locator(locator);
  const count = await target?.count().catch(() => 0);
  return count === 1 ? target : undefined;
}
