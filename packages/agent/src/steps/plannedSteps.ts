import type { Candidate, PlanStep, StepObjection } from "@desirepath/core";
import { matchByName, meantBy, switches, targetName } from "@desirepath/decision";
import { pageChanged } from "../pageChange.js";
import type { Observation } from "../StateObserver.js";

/** Clicks that go somewhere or switch something that can be switched back. */
const HARMLESS_ROLES = new Set([
  "link",
  "tab",
  "radio",
  "checkbox",
  "switch",
  "option",
  "combobox",
  "treeitem",
  "menuitem",
  "menuitemradio",
  "menuitemcheckbox",
]);

/** Enter and buttons may submit; typing, choosing, links and what only unfolds do not. */
export function changesSomething(step: PlanStep, candidate: Candidate): boolean {
  if (step.kind === "press") return true;
  if (step.kind !== "click" || candidate.status?.expanded !== undefined) return false;
  return !HARMLESS_ROLES.has(candidate.role);
}

/** The card text behind a name is only known once the page was seen. */
export function sameTarget(a: string, b: string): boolean {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  return x === y || x.startsWith(`${y} (`) || y.startsWith(`${x} (`);
}

export function sameStep(a: PlanStep, b: PlanStep): boolean {
  if (a.kind !== b.kind || a.text !== b.text || a.variable !== b.variable) return false;
  return sameTarget(a.target, b.target);
}

/** What came too early may well come later in the new plan, only not at once. */
export function repeats(steps: readonly PlanStep[], { step, concern }: StepObjection): boolean {
  const suspects = concern === "first" ? steps.slice(0, 1) : steps;
  return suspects.some((s) => sameStep(s, step));
}

export type FoundStep = { step: PlanStep; candidate: Candidate };

export function asFound(step: PlanStep, candidate: Candidate): FoundStep {
  const target = targetName(candidate, step.target);
  return { step: { ...step, candidateId: candidate.id, target }, candidate };
}

export function twinsOf({ role, name }: Candidate, on: Observation): Candidate[] {
  return on.candidates.filter((c) => c.role === role && c.name === name);
}

export function leadsOn({ step, candidate }: FoundStep, from: Observation, to: Observation) {
  const standsAlone = twinsOf(candidate, from).length < 2;
  return standsAlone && changesSomething(step, candidate) && pageChanged(from, to);
}

const namedBy = (step: PlanStep, candidates: readonly Candidate[]): Candidate | undefined =>
  meantBy({ ...step, candidateId: null }, candidates) ?? matchByName(candidates, step.target);

export function foundBeforeLeaving(
  steps: readonly PlanStep[],
  candidates: readonly Candidate[],
): FoundStep[] {
  const found: FoundStep[] = [];
  for (const step of steps) {
    const candidate = namedBy(step, candidates);
    if (candidate) found.push(asFound(step, candidate));
    if (step.kind !== "fill" && !switches(step, candidate)) break;
  }
  return found;
}
