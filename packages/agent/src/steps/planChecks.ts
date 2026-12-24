import type { PlanStep } from "@desirepath/core";
import { meantBy } from "@desirepath/decision";
import { isSlip } from "../PlanRun.js";
import type { PlanStepResult } from "../PlanStepRunner.js";
import { relocate } from "../planTarget.js";
import type { Observation } from "../StateObserver.js";

/** The browser refused to go back and the page is as it was: the plan may go on if `next` is there. */
export function staysOnPlan(
  result: PlanStepResult,
  steps: readonly [refused: PlanStep, next: PlanStep | undefined],
  [planned, page]: readonly [Observation, Observation],
): boolean {
  const [refused, next] = steps;
  if (refused.kind !== "back" || !isSlip(result) || next === undefined) return false;
  if (next.kind === "back" || next.kind === "open" || next.kind === "wait") return false;
  return (
    meantBy(next, page.candidates) !== undefined || relocate(next, planned, page) !== undefined
  );
}
