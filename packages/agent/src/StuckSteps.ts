import type { PlanStep } from "@desirepath/core";
import type { Observation } from "./StateObserver.js";

/** Same step on a page with the same controls; ids are renumbered on every look, so names count. */
const keyOf = (step: PlanStep, on: Observation): string =>
  `${on.url}|${on.state.hash}|${step.kind}|${step.target.toLowerCase()}`;

/** What to type, by variable name. */
function describe(step: PlanStep): string {
  const value = step.variable === undefined ? step.text : `$${step.variable}`;
  return `${step.kind} "${step.target}"${value === undefined ? "" : ` with ${value}`}`;
}

/**
 * The planned steps that did not work. The planner is asked again after the first failure; when it
 * wants the same step on the same page and that fails, too, another plan will not help.
 */
export class StuckSteps {
  private readonly failed = new Set<string>();
  /** The last step that did not work, for whoever tries it next. */
  trouble: string | undefined;

  hasFailed(step: PlanStep, on: Observation): boolean {
    return this.failed.has(keyOf(step, on));
  }

  /** Notes a failure; true when it is not the first one. */
  note(step: PlanStep, on: Observation, why: string): boolean {
    const again = this.hasFailed(step, on);
    this.failed.add(keyOf(step, on));
    this.trouble = `${describe(step)}: ${why}`;
    return again;
  }
}
