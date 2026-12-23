import type { PlanStep } from "@desirepath/core";
import { placeholderFor } from "@desirepath/decision";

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

/** Short values would match by accident ("a"), so containment needs a few characters. */
const MIN_CONTAINED = 4;

function holdsSecret(text: string, variables: Readonly<Record<string, string>>): boolean {
  const lower = text.toLowerCase();
  return Object.values(variables).some((value) => {
    const secret = value.toLowerCase();
    if (secret === "") return false;
    return lower === secret || (secret.length >= MIN_CONTAINED && lower.includes(secret));
  });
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
