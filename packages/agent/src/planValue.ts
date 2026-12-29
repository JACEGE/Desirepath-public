import type { PlanStep } from "@desirepath/core";
import { placeholderFor } from "@desirepath/decision";
import { ValueMask } from "./script/ValueMask.js";
import { isFromTask } from "./fromTask.js";

export type PlannedValue = {
  /** What gets typed. */
  value: string;
  /** `%name%`, recorded as the action's value. */
  placeholder?: string;
  /** From the task, so it may be stored in the graph and typed again. */
  literal?: string;
  /** Shown in later history: never a variable's value. */
  typed?: string;
};

function holdsSecret(text: string, variables: Readonly<Record<string, string>>): boolean {
  const lower = text.toLowerCase();
  const whole = Object.values(variables).some((v) => v !== "" && v.toLowerCase() === lower);
  return whole || new ValueMask(variables).holds(text);
}

/** Why a step cannot work whatever the page shows: a model made its variable up. */
export function unknownVariable(
  { variable }: PlanStep,
  variables: Readonly<Record<string, string>>,
): string | undefined {
  if (variable === undefined || Object.hasOwn(variables, variable)) return undefined;
  const known = Object.keys(variables).map((name) => `$${name}`);
  const only = known.length === 0 ? "" : ` (only ${known.join(", ")})`;
  return `there is no variable $${variable}${only}: write the words of the task that belong here`;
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
  return { value: text, typed: text, ...(isFromTask(text, task) ? { literal: text } : {}) };
}
