import type { Action, Candidate } from "@desirepath/core";
import type { InspectedElement } from "@desirepath/perception";
import { elementTarget } from "../ActionResolver.js";
import type { ClickGate } from "../ClickGate.js";
import { clickRisk } from "../irreversibleGate.js";
import type { ValueMask } from "./ValueMask.js";

export type ElementKind = "click" | "fill" | "select" | "press";

/** A control perception did not list, in the shape everything else works with. */
export function unlisted(control: { role: string; name: string }): Candidate {
  return {
    ...control,
    id: "script",
    actions: ["click"],
    box: { x: 0, y: 0, w: 0, h: 0 },
    source: "dom",
    locator: "script",
  };
}

/**
 * The run's irreversible gate for a script step. A script may point at an inner part or at a box around
 * the control, so everything that can react to the click is judged, not only what was pointed at.
 */
export async function passesGate(args: {
  gate: ClickGate;
  kind: ElementKind;
  candidate: Candidate | undefined;
  seen: InspectedElement;
  mask: ValueMask;
}): Promise<boolean> {
  const { gate, kind, candidate, seen, mask } = args;
  const judge = (c: Candidate, as: ElementKind) => {
    const action: Action = { kind: as, target: elementTarget(c) };
    return { action, candidate: c, risk: clickRisk(action, c) };
  };
  const clicks = kind === "click" || kind === "press";
  const judged = [
    ...(candidate ? [judge(candidate, kind)] : []),
    ...(clicks ? seen.controls.map((c) => judge(unlisted(c), "click")) : []),
  ];
  const found = judged.find((j) => j.risk !== undefined) ?? judged[0];
  if (!found) return true;
  // The gate logs the name; hiding a value in it must not hide the reason to ask.
  const shown = { ...found.candidate, name: mask.text(found.candidate.name) };
  const masked = judge(shown, found.action.kind === "press" ? "press" : kind);
  const asked = masked.risk === undefined ? found : masked;
  return (await gate.check({ ...asked, phase: "step" })) === "ok";
}
