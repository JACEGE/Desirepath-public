import type { Candidate, PlanStep } from "@desirepath/core";
import { placeholderFor } from "@desirepath/decision";
import { ValueMask } from "./script/ValueMask.js";
import { textOrigin } from "./textOrigin.js";

export type PlannedValue = {
  /** What gets typed. */
  value: string;
  /** `%name%`, recorded as the action's value. */
  placeholder?: string;
  /** What a repeat may type again, so it is stored in the graph: never a value that only the page or the day gave. */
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

type Field = Pick<Candidate, "secret">;

/**
 * An option has to be on the page again or the step fails. A number that is not from the task may be
 * another one by then, and a password somebody made up is not for the graph.
 */
function canRepeat({ kind }: PlanStep, text: string, on: Field & { task: string }): boolean {
  if (kind === "select") return true;
  const origin = textOrigin(text, on.task);
  return origin === "task" || (origin === "words" && !on.secret);
}

/** The value of a fill/select step, or null when the plan gives none that can be used. */
export function plannedValue(
  step: PlanStep,
  variables: Readonly<Record<string, string>>,
  on: Field & { task: string },
): PlannedValue | null {
  if (step.variable !== undefined) {
    const value = variables[step.variable];
    if (value === undefined) return null;
    const placeholder = placeholderFor(step.variable);
    return placeholder === undefined ? { value } : { value, placeholder };
  }
  const { text } = step;
  if (text === undefined) return null;
  if (text === "") return { value: "", literal: "" };
  if (holdsSecret(text, variables)) return { value: text };
  return { value: text, typed: text, ...(canRepeat(step, text, on) ? { literal: text } : {}) };
}
