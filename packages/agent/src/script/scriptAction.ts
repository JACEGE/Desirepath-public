import type { Action, Candidate, ScriptAct } from "@desirepath/core";
import type { InspectedElement } from "@desirepath/perception";
import { type ResolvedAction, elementTarget } from "../ActionResolver.js";
import { plannedValue } from "../planValue.js";
import type { ElementKind } from "./scriptGate.js";
import type { ValueMask } from "./ValueMask.js";

/** What a call is to the gate and the graph; undefined = it only moves the pointer or the focus. */
export function kindOf(call: ScriptAct, candidate: Candidate | undefined): ElementKind | undefined {
  switch (call.do) {
    case "click":
    case "check":
    case "uncheck":
      return "click";
    case "fill":
    case "type":
      return "fill";
    case "select":
      return "select";
    case "press":
      if (call.key !== "Enter") return undefined;
      return candidate?.actions.includes("fill") ? "press" : "click";
    case "hover":
      return undefined;
  }
}

/** The listed control does the same when clicked on replay. A plain box may hold other things to click. */
function clicksSame(candidate: Candidate, seen: InspectedElement): boolean {
  return seen.listed || candidate.role !== "generic";
}

/** Whether one of the graph's own step kinds, on a control a replay can find again, does the same. */
export function isReplayable(
  call: ScriptAct,
  kind: ElementKind,
  on: { candidate: Candidate; seen: InspectedElement; mask: ValueMask },
): boolean {
  const { candidate, seen, mask } = on;
  if (mask.holds(`${candidate.name}\n${candidate.locator}`)) return false;
  if (kind === "click") return call.do !== "press" && clicksSame(candidate, seen);
  return seen.listed && candidate.actions.includes(kind === "press" ? "fill" : kind);
}

/** The step as history and graph know it: a variable's placeholder, never its value. */
export function resolvedAction(
  call: ScriptAct,
  candidate: Candidate,
  kind: ElementKind,
  known: { variables: Readonly<Record<string, string>>; task: string },
): ResolvedAction {
  const step = { candidateId: null, kind, target: candidate.name };
  const planned =
    "value" in call
      ? plannedValue({ ...step, ...call.value }, known.variables, {
          task: known.task,
          secret: candidate.secret,
        })
      : null;
  const action: Action = {
    kind,
    target: elementTarget(candidate),
    ...(planned?.placeholder === undefined ? {} : { value: planned.placeholder }),
    ...(planned?.literal === undefined ? {} : { literal: planned.literal }),
  };
  const exec = { kind, locator: candidate.locator };
  return { action, exec, usedLlm: false, typed: planned?.typed };
}
