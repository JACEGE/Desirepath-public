import type { PlanStep, StepObjection } from "@desirepath/core";
import type { Observation } from "../StateObserver.js";

export type Check = {
  on: Observation;
  steps: readonly PlanStep[];
  answer: Promise<void>;
  request: { isLate: boolean };
  found?: readonly StepObjection[];
};

export function partAbout(check: Check, step: PlanStep): Check {
  const part: Check = { ...check, steps: [step] };
  part.answer = check.answer.then(() => {
    part.found = (check.found ?? []).filter((objection) => objection.step === step);
  });
  return part;
}
