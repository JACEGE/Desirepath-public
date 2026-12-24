import type { Candidate, PlanStep } from "@desirepath/core";

const CHOICE_ROLES = new Set([
  "radio",
  "checkbox",
  "switch",
  "option",
  "menuitemradio",
  "menuitemcheckbox",
]);

const wordsOf = (text: string): string[] => text.split(/[^\p{L}\p{N}]+/u).filter((w) => w !== "");

/** The listed element a step means: by its id, else the only one of that name. */
export function meantBy(step: PlanStep, candidates: readonly Candidate[]): Candidate | undefined {
  const known = candidates.find((c) => c.id === step.candidateId);
  if (known) return known;
  const named = candidates.filter((c) => c.name.toLowerCase() === step.target.toLowerCase());
  return named.length === 1 ? named[0] : undefined;
}

/** The step itself switches something: an option, a radio button, a checkbox. */
export function switches(step: PlanStep, meant: Candidate | undefined): boolean {
  if (step.kind === "select") return true;
  return step.kind === "click" && meant !== undefined && CHOICE_ROLES.has(meant.role);
}

/** The step picks one of several things the page shows: a switch, or one of several equal controls. */
export function isChoice(step: PlanStep, candidates: readonly Candidate[]): boolean {
  const meant = meantBy(step, candidates);
  if (!meant) return false;
  return switches(step, meant) || (step.kind === "click" && meant.context !== undefined);
}

/**
 * An option that is only a number or a code sign says nothing about what it stands for ("1005"),
 * unless the task names one of its neighbours ("size 43"): nobody can tell whether it is the right one.
 */
export function saysNothing(step: PlanStep, meant: Candidate | undefined, task: string): boolean {
  if (step.kind !== "select" || step.text === undefined || /\p{L}/u.test(step.text)) return false;
  const asked = new Set(wordsOf(task));
  const named = (option: string) => {
    const words = wordsOf(option);
    return words.length > 0 && words.every((word) => asked.has(word));
  };
  return !(meant?.options?.offered ?? []).some(named);
}
