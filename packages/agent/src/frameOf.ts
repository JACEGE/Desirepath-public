import type { Frame, Page } from "playwright";
import { ENTER_FRAME } from "@desirepath/perception";
import type { ExecStep } from "./Executor.js";

/** A frame that cannot be found this fast is left to the action itself to report. */
const LOOKUP_MS = 500;

/**
 * The frame a step acts in, looked up before the action: settling has to watch that document too,
 * because changes inside a frame are invisible to the top page's observers.
 */
export async function frameOf(page: Page, exec: ExecStep): Promise<Frame | undefined> {
  if (!("locator" in exec)) return undefined;
  const end = exec.locator.lastIndexOf(ENTER_FRAME);
  if (end < 0) return undefined;
  const root = page.locator(`${exec.locator.slice(0, end + ENTER_FRAME.length)}:root`);
  const element = await root.elementHandle({ timeout: LOOKUP_MS }).catch(() => null);
  return (await element?.ownerFrame()) ?? undefined;
}
