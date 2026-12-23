import type { PageHandle } from "@desirepath/core";
import { z } from "zod";

const SCRIPT = `[...new Set([...document.links].map((a) => a.origin))]`;

/** The origins the page links to; [] while it cannot be evaluated. */
export async function linkOrigins(page: PageHandle): Promise<string[]> {
  try {
    return z.array(z.string()).parse(await page.evaluate(SCRIPT));
  } catch {
    return [];
  }
}
