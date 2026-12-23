import type { PlanStep } from "@desirepath/core";
import { placeholderFor } from "@desirepath/decision";
import { ValueMask } from "./script/ValueMask.js";

export type PlannedValue = {
  /** What gets typed. */
  value: string;
  /** `%name%`, recorded as the action's value. */
  placeholder?: string;
  /** Quoted from the goal, so it may be stored in the graph. */
  literal?: string;
  /** Shown in later history: never a variable's value. */
  typed?: string;
};

function holdsSecret(text: string, variables: Readonly<Record<string, string>>): boolean {
  const lower = text.toLowerCase();
  const whole = Object.values(variables).some((v) => v !== "" && v.toLowerCase() === lower);
  return whole || new ValueMask(variables).holds(text);
}

/** The value of a fill/select step, or null when the plan gives none that can be used. */
export function plannedValue(
  step: PlanStep,
  variables: Readonly<Record<string, string>>,
  task: string,
): PlannedValue | null {
  if (step.variable !== undefined) {
    const value = variables[step.variable];
    if (value === undefined) return null;
    const placeholder = placeholderFor(step.variable);
    return placeholder === undefined ? { value } : { value, placeholder };
  }
  const { text } = step;
  if (text === undefined) return null;
  if (text === "" || holdsSecret(text, variables)) return { value: text };
  const quoted = task.toLowerCase().includes(text.toLowerCase());
  return { value: text, typed: text, ...(quoted ? { literal: text } : {}) };
}
