import type { ElementHandle } from "playwright";
import type { ScriptAct } from "@desirepath/core";
import type { InspectedElement } from "@desirepath/perception";
import { withLimits } from "../abort.js";
import { ActionError } from "../ActionError.js";
import { chooseOption } from "../chooseOption.js";
import { coverOf } from "../coveredBy.js";
import type { ExecResult } from "../Executor.js";
import { fillField } from "../fillField.js";
import type { SecretAddresses } from "../SecretAddresses.js";
import { ScriptError } from "./ScriptError.js";

/** Real text to type, filled in at the last moment. */
export type Hands = {
  call: ScriptAct;
  value: string;
  seen: InspectedElement;
  timeoutMs: number;
  secrets: Pick<SecretAddresses, "keepOut">;
};

/** Typing a line break key by key would press Enter behind the gate's back. */
export function refuseHiddenEnter(call: ScriptAct, value: string): void {
  if (call.do === "type" && /\p{Cc}/u.test(value)) {
    throw new ScriptError("pressSequentially cannot type line breaks or tabs, use fill");
  }
}

async function perform(element: ElementHandle, hands: Hands): Promise<void> {
  const { call, value, timeoutMs: timeout, secrets } = hands;
  if (call.do === "fill" || call.do === "type") await secrets.keepOut(element, value);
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
      return fillField(element, value, timeout);
    case "type":
      if (!(await element.isEditable())) throw new ScriptError("this is not a text field");
      return element.type(value, { timeout });
    case "press":
      return element.press(call.key, { timeout });
    case "select":
      return chooseOption(element, value, timeout);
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
  select: "the option could not be chosen",
};

/** Why the browser refused, without its own message: that one quotes values. */
async function reasonOf(error: unknown, element: ElementHandle, call: ScriptAct): Promise<string> {
  if (error instanceof ActionError) return `the element ${error.message}`;
  if (error instanceof ScriptError) return error.message;
  const cover = await coverOf(element);
  return cover === undefined ? NOT_DONE[call.do] : `${NOT_DONE[call.do]}; it ${cover}`;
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
    return { ok: false, error: await reasonOf(error, element, hands.call), durationMs: took() };
  }
}
