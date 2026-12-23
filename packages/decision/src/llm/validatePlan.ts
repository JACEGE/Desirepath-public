import type { Candidate, PlanResult, PlanStep } from "@desirepath/core";
import type { AnswerStep, PlanAnswer } from "./planSchema.js";

export const MAX_PLAN_STEPS = 12;

const ENTER_SUFFIX = ":enter";

type ElementKind = Exclude<AnswerStep["k"], "back">;

type Placed = Pick<PlanStep, "candidateId" | "kind" | "target">;

/** Name plus card text, so that one of several equal names can still be told apart later. */
function targetName(c: Candidate, fallback: string): string {
  if (c.name.trim() === "") return fallback;
  return c.context ? `${c.name} (${c.context})` : c.name;
}

/** Where a press goes: the offered Enter step, else it is located after the fill that offers it. */
function placePress(field: Candidate, byId: ReadonlyMap<string, Candidate>, t: string): Placed {
  const offer = field.actions.includes("press") ? field : byId.get(`${field.id}${ENTER_SUFFIX}`);
  return { candidateId: offer?.id ?? null, kind: "press", target: targetName(field, t) };
}

/** The answered id as a listed candidate; `<id>:enter` stands for its field. */
function lookUp(id: string | null, byId: ReadonlyMap<string, Candidate>): Candidate | undefined {
  if (id === null) return undefined;
  const base = id.endsWith(ENTER_SUFFIX) ? id.slice(0, -ENTER_SUFFIX.length) : id;
  return byId.get(base) ?? byId.get(id);
}

/** A kind the element does not offer is corrected only when it offers just one. */
function onElement(found: Candidate, asked: ElementKind, t: string): Placed | null {
  const only = found.actions.length === 1 ? found.actions[0] : undefined;
  const kind = found.actions.includes(asked) ? asked : only;
  const target = targetName(found, t);
  return kind === undefined || target === "" ? null : { candidateId: found.id, kind, target };
}

/** Ties a step to a listed candidate; null = the step cannot be executed as answered. */
function place(step: AnswerStep, byId: ReadonlyMap<string, Candidate>): Placed | null {
  const found = lookUp(step.i, byId);
  const t = step.t.trim();
  const { k } = step;
  if (k === "back") return { candidateId: null, kind: k, target: t || "previous page" };
  if (!found) return t === "" ? null : { candidateId: null, kind: k, target: t };
  const takesEnter = found.actions.includes("press") || found.actions.includes("fill");
  return k === "press" && takesEnter ? placePress(found, byId, t) : onElement(found, k, t);
}

/** Adds what to type or choose; null = the step names a variable that does not exist. */
function withValue(
  placed: Placed,
  step: AnswerStep,
  variableNames: readonly string[],
): PlanStep | null {
  if (placed.kind !== "fill" && placed.kind !== "select") return placed;
  if (step.v) return variableNames.includes(step.v) ? { ...placed, variable: step.v } : null;
  return step.x === undefined ? placed : { ...placed, text: step.x };
}

/**
 * Turns the model's answer into a plan that only refers to what exists. The plan is cut at the
 * first step that cannot be executed, because later steps build on it. `done` wins over steps:
 * a model that says the task is finished must not trigger further actions.
 */
export function validatePlan(
  answer: PlanAnswer,
  shown: readonly Candidate[],
  variableNames: readonly string[],
): PlanResult {
  const steps: PlanStep[] = [];
  const byId = new Map(shown.map((c) => [c.id, c]));
  for (const raw of answer.d ? [] : answer.s.slice(0, MAX_PLAN_STEPS)) {
    const placed = place(raw, byId);
    const step = placed && withValue(placed, raw, variableNames);
    if (!step) break;
    steps.push(step);
  }
  return { done: answer.d, steps, reason: answer.r };
}
