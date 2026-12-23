import type { ElementHandle } from "playwright";
import type { ScriptAct } from "@desirepath/core";
import type { InspectedElement } from "@desirepath/perception";
import { withLimits } from "../abort.js";
import type { ExecResult } from "../Executor.js";
import { ScriptError } from "./ScriptError.js";

/** Real text to type, filled in at the last moment. */
export type Hands = { call: ScriptAct; value: string; seen: InspectedElement; timeoutMs: number };

/** Typing a line break key by key would press Enter behind the gate's back. */
export function refuseHiddenEnter(call: ScriptAct, value: string): void {
  if (call.do === "type" && /\p{Cc}/u.test(value)) {
    throw new ScriptError("pressSequentially cannot type line breaks or tabs, use fill");
  }
}

async function perform(element: ElementHandle, hands: Hands): Promise<void> {
  const { call, value, timeoutMs: timeout } = hands;
  switch (call.do) {
    case "click":
      // Exactly the point whose controls the gate has seen.
      return element.click({ timeout, position: hands.seen.point });
    case "hover":
      return element.hover({ timeout });
    case "check":
      return element.check({ timeout });
    case "uncheck":
      return element.uncheck({ timeout });
    case "fill":
      return element.fill(value, { timeout });
    case "type":
      if (!(await element.isEditable())) throw new ScriptError("this is not a text field");
      return element.type(value, { timeout });
    case "press":
      return element.press(call.key, { timeout });
    case "select":
      await element.selectOption(value, { timeout });
  }
}

const NOT_DONE: Record<ScriptAct["do"], string> = {
  click: "the click did not go through",
  hover: "the hover did not go through",
  check: "it could not be checked (is it a checkbox?)",
  uncheck: "it could not be unchecked (is it a checkbox?)",
  fill: "it could not be filled (is it a text field?)",
  type: "it could not be typed into (is it a text field?)",
  press: "the key could not be pressed",
  select: "no such option, or not a native select (then click it and click the option)",
};

/** Why the browser refused, without its own message: that one quotes values. */
function whyNot(call: ScriptAct, seen: InspectedElement): string {
  const covered = seen.coveredBy === undefined ? "" : `; it is covered by <${seen.coveredBy}>`;
  return `${NOT_DONE[call.do]}${covered}`;
}

/** Makes one call on the element that was judged before. Never throws, like the executor. */
export async function carryOut(
  element: ElementHandle,
  hands: Hands,
  signal: AbortSignal,
): Promise<ExecResult> {
  const started = performance.now();
  const took = () => performance.now() - started;
  try {
    const limits = { signal, timeoutMs: 2 * hands.timeoutMs };
    await withLimits(perform(element, hands), limits, "script line");
    return { ok: true, durationMs: took() };
  } catch (error) {
    const why = error instanceof ScriptError ? error.message : whyNot(hands.call, hands.seen);
    return { ok: false, error: why, durationMs: took() };
  }
}
