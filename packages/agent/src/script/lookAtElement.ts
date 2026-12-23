import type { ElementHandle, Frame, Page } from "playwright";
import type { Candidate, ScriptAct } from "@desirepath/core";
import {
  INSPECT_ELEMENT,
  type InspectedElement,
  InspectedElementSchema,
} from "@desirepath/perception";
import { refuseCheckControl } from "../humanCheck.js";
import type { Observation, StateObserver } from "../StateObserver.js";
import { ScriptError } from "./ScriptError.js";

export type Judged = {
  from: Observation;
  seen: InspectedElement;
  /** The listed control that reacts, if there is one. */
  candidate: Candidate | undefined;
  frame: Frame | undefined;
};

/** Why the call must not or cannot be made on this element. */
function refusal(call: ScriptAct, seen: InspectedElement, listed: boolean): string | undefined {
  if (seen.opaque) {
    return "this is a frame, a canvas or a closed component: use page.frameLocator for a frame, else it is out of reach";
  }
  if (call.do === "click" && !seen.point) {
    return "its middle is outside the window, point at a smaller element";
  }
  if (call.do !== "press") return undefined;
  if (!seen.focused) return "it does not take the keyboard focus";
  const blind = call.key === "Enter" && !(listed && seen.listed);
  return blind ? "Enter only works on a field or control, click instead" : undefined;
}

/** Looks at the page as it is right now, and at what the call would really touch. */
export async function lookAtElement(
  parts: { page: Page; observer: Pick<StateObserver, "observe">; lineMs: number },
  call: ScriptAct,
  element: ElementHandle,
  signal: AbortSignal,
): Promise<Judged> {
  await element.scrollIntoViewIfNeeded({ timeout: parts.lineMs }).catch(() => undefined);
  if (call.do === "press") await element.focus();
  const from = await parts.observer.observe(signal);
  const seen = InspectedElementSchema.parse(await element.evaluate(INSPECT_ELEMENT));
  const owner = await element.ownerFrame();
  const frame = owner && owner !== parts.page.mainFrame() ? owner : undefined;
  for (const name of ["", ...seen.controls.map((c) => c.name)]) {
    refuseCheckControl(parts.page, frame, name);
  }
  const candidate = from.candidates.find((c) => c.id === seen.listedId);
  const why = refusal(call, seen, candidate !== undefined);
  if (why !== undefined) throw new ScriptError(why);
  return { from, seen, candidate, frame };
}

/** Recording a click for a box that is ticked already would untick it on replay. */
export async function isAlready(call: ScriptAct, element: ElementHandle): Promise<boolean> {
  if (call.do !== "check" && call.do !== "uncheck") return false;
  const checked = await element.isChecked().catch(() => {
    throw new ScriptError("this is not a checkbox or radio button");
  });
  return checked === (call.do === "check");
}
