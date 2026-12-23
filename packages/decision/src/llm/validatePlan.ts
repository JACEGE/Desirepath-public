import type { Candidate, DoneProof, PlanResult, PlanStep } from "@desirepath/core";
import { shareWord } from "../grounding/matchByName.js";
import type { AnswerLine, ElementLine } from "./planLines.js";

export const MAX_PLAN_STEPS = 15;

const VARIABLE = /^\$([A-Za-z]\w*)$/;

type Placed = Pick<PlanStep, "candidateId" | "kind" | "target">;

/** Name plus card text, so that one of several equal names can still be told apart later. */
function targetName(c: Candidate, fallback: string): string {
  if (c.name.trim() === "") return fallback;
  return c.context ? `${c.name} (${c.context})` : c.name;
}

/** The numbered candidate, unless the name written next to the number plainly means another one. */
function lookUp(line: ElementLine, shown: readonly Candidate[]): Candidate | undefined {
  const found = line.index === undefined ? undefined : shown[line.index];
  if (!found || line.name === "" || found.name.trim() === "") return found;
  return shareWord(`${found.name} ${found.context ?? ""}`, line.name) ? found : undefined;
}

/** Clicking into a text field is no step of its own: filling it does that. */
function isTextField(found: Candidate | undefined): boolean {
  return found !== undefined && found.actions.every((action) => action === "fill");
}

/** A kind the element does not offer is corrected only when it offers just one. */
function onElement(found: Candidate, line: ElementLine): Placed | null {
  const only = found.actions.length === 1 ? found.actions[0] : undefined;
  const enter = line.kind === "press" && found.actions.includes("fill");
  const kind = enter || found.actions.includes(line.kind) ? line.kind : only;
  const target = targetName(found, line.name);
  return kind === undefined || target === "" ? null : { candidateId: found.id, kind, target };
}

/** Ties a line to a listed candidate, else to the name to look for; null = neither. */
function place(line: ElementLine, shown: readonly Candidate[]): Placed | null {
  const found = lookUp(line, shown);
  if (found) return onElement(found, line);
  return line.name === "" ? null : { candidateId: null, kind: line.kind, target: line.name };
}

/** Adds what to type or choose; null = the step names a variable that does not exist. */
function withValue(
  placed: Placed,
  value: string | undefined,
  variableNames: readonly string[],
): PlanStep | null {
  if (placed.kind !== "fill" && placed.kind !== "select") return placed;
  if (value === undefined) return placed;
  const variable = VARIABLE.exec(value)?.[1];
  // "$Hello there" is a text that wrongly got the sign of a variable; "$20" is a price.
  if (variable === undefined) return { ...placed, text: value.replace(/^\$(?=\p{L})/u, "") };
  return variableNames.includes(variable) ? { ...placed, variable } : null;
}

/** A bare `done` names no part, so it proves nothing. */
function toProof(line: AnswerLine): DoneProof[] {
  if (line.kind !== "done" || line.name === "") return [];
  return [{ part: line.name, shownBy: line.value ?? "" }];
}

function toStep(
  line: AnswerLine,
  shown: readonly Candidate[],
  variableNames: readonly string[],
): PlanStep | null {
  if (line.kind === "done" || line.kind === "stuck") return null;
  if (line.kind === "back") {
    return { candidateId: null, kind: "back", target: line.name || "previous page" };
  }
  if (line.kind === "open") {
    return line.name === "" ? null : { candidateId: null, kind: "open", target: line.name };
  }
  const placed = place(line, shown);
  return placed && withValue(placed, line.value, variableNames);
}

/**
 * Turns the model's answer into a plan that only refers to what exists. The plan is cut at the
 * first step that cannot be executed, because later steps build on it. Only a leading `done` is a
 * verdict: one after steps merely says where the plan ends.
 */
export function validatePlan(
  lines: readonly AnswerLine[],
  shown: readonly Candidate[],
  variableNames: readonly string[],
): PlanResult {
  const steps: PlanStep[] = [];
  for (const line of lines.slice(0, MAX_PLAN_STEPS)) {
    if (line.kind === "click" && isTextField(lookUp(line, shown))) continue;
    const step = toStep(line, shown, variableNames);
    if (!step) break;
    steps.push(step);
  }
  const stuck = lines.find((line) => line.kind === "stuck");
  const reason = stuck?.name ?? "";
  if (lines[0]?.kind !== "done") return { done: false, steps, reason };
  return { done: true, proof: lines.flatMap(toProof), steps, reason };
}
