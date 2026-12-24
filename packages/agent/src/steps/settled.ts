import type { Candidate, PlanStep, StepObjection } from "@desirepath/core";
import { isChoice } from "@desirepath/decision";
import type { Observation } from "../StateObserver.js";
import { sameStep, sameTarget } from "./plannedSteps.js";

export type DoneStep = { step: PlanStep; candidate: Candidate; from: Observation; to: Observation };

const named = (step: PlanStep, on: Observation): Candidate[] =>
  on.candidates.filter((c) => sameTarget(c.name, step.target));

const isOn = ({ status }: Candidate): boolean | undefined => status?.checked ?? status?.selected;

/**
 * Whether a done step answers an objection. One to a step that came too early, or that does not count (not
 * done, and no choice that is still to be made), is answered by doing something else. Any other step has
 * to be undone or replaced.
 */
export function settles(objection: StepObjection, counts: boolean, done: DoneStep): boolean {
  const { step: wrong, concern } = objection;
  const { step, candidate, from, to } = done;
  if (concern === "first" || !counts) return !sameStep(step, wrong);
  if (wrong.kind !== "click") {
    return (
      step.kind === wrong.kind && sameTarget(step.target, wrong.target) && !sameStep(step, wrong)
    );
  }
  const states = named(wrong, to).map(isOn);
  if (states.includes(true)) return false;
  if (states.includes(false)) return true;
  // Equal controls without a state ("Choose" on every card): another one of them was taken.
  const group = named(wrong, from).filter((c) => c.role === candidate.role);
  return !sameStep(step, wrong) && group.length > 0 && isChoice(step, from.candidates);
}
