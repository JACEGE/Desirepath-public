import type { PlanStep } from "@desirepath/core";

/** A planned step in words; what to type by variable name. */
export function stepText(step: PlanStep): string {
  const value = step.variable === undefined ? step.text : `$${step.variable}`;
  return `${step.kind} "${step.target}"${value === undefined ? "" : ` with ${value}`}`;
}
