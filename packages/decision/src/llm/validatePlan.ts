import type { Candidate, DoneProof, PlanResult, PlanStep } from "@desirepath/core";
import { containsWords, sameWords, shareWord } from "../grounding/matchByName.js";
import type { AnswerLine, ElementLine, PlanAnswer } from "./planLines.js";

export const MAX_PLAN_STEPS = 15;

const VARIABLE = /^\$([A-Za-z]\w*)$/;

/** "5 seconds" is no text to wait for. */
const DURATION = /^\d+\s*(?:ms|s|secs?|seconds?)$/i;

type Placed = Pick<PlanStep, "candidateId" | "kind" | "target">;

/**
 * Name plus card text, so that one of several equal names can still be told apart later. An element
 * without a name is found by its id; it is called by what the model wrote, its card or its role.
 */
export function targetName(c: Candidate, written: string): string {
  if (c.name.trim() === "") return written || c.context || `unnamed ${c.role}`;
  return c.context ? `${c.name} (${c.context})` : c.name;
}

/** The one element a line of the list describes that was copied without its number. */
function describedBy(
  { name, role, context }: ElementLine,
  shown: readonly Candidate[],
): Candidate | undefined {
  if (role === undefined) return undefined;
  const fits = shown.filter((c) => c.role === role && sameWords(c.name, name));
  // A long card text may be copied only in part.
  const inCard = (c: Candidate) =>
    c.context !== undefined && containsWords(c.context, context ?? "");
  const meant = context === undefined ? fits : fits.filter(inCard);
  return meant.length === 1 ? meant[0] : undefined;
}

/** The numbered candidate, unless the name written next to the number plainly means another one. */
function lookUp(line: ElementLine, shown: readonly Candidate[]): Candidate | undefined {
  if (line.index === undefined) return describedBy(line, shown);
  const found = shown[line.index];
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
  if (kind === undefined) return null;
  return { candidateId: found.id, kind, target: targetName(found, line.name) };
}

/** Ties a line to a listed candidate, else to the name to look for; null = neither. */
function place(line: ElementLine, shown: readonly Candidate[]): Placed | null {
  const found = lookUp(line, shown);
  if (found) return onElement(found, line);
  if (line.name === "") return null;
  const target = line.context ? `${line.name} (${line.context})` : line.name;
  return { candidateId: null, kind: line.kind, target };
}

/** Adds what to type or choose. */
function withValue(placed: Placed, value: string | undefined): PlanStep {
  if (placed.kind !== "fill" && placed.kind !== "select") return placed;
  if (value === undefined) return placed;
  const variable = VARIABLE.exec(value)?.[1];
  // "$Hello there" is a text that wrongly got the sign of a variable; "$20" is a price.
  if (variable === undefined) return { ...placed, text: value.replace(/^\$(?=\p{L})/u, "") };
  return { ...placed, variable };
}

/** A bare `done` names no part, so it proves nothing. */
function toProof(line: AnswerLine): DoneProof[] {
  if (line.kind !== "done" || line.name === "") return [];
  return [{ part: line.name, shownBy: line.value ?? "" }];
}

function toStep(line: AnswerLine, shown: readonly Candidate[]): PlanStep | null {
  if (line.kind === "done" || line.kind === "stuck") return null;
  if (line.kind === "back") {
    return { candidateId: null, kind: "back", target: line.name || "previous page" };
  }
  if (line.kind === "wait") {
    const settle = line.name === "" || DURATION.test(line.name);
    if (settle) return { candidateId: null, kind: "wait", target: "the page to settle" };
    return { candidateId: null, kind: "wait", target: line.name, text: line.name };
  }
  if (line.kind === "open") {
    return line.name === "" ? null : { candidateId: null, kind: "open", target: line.name };
  }
  const placed = place(line, shown);
  return placed && withValue(placed, line.value);
}

/**
 * Turns the model's answer into a plan that only refers to what exists. The plan is cut at the
 * first step that cannot be read, because later steps build on it. A variable that does not exist
 * stays in its step: whoever runs the step tells the next plan. Only a leading `done` is a verdict:
 * one after steps says that they complete the task, if none of them was cut off.
 */
export function validatePlan(
  { lines, closed }: PlanAnswer,
  shown: readonly Candidate[],
): PlanResult {
  const planned = lines.filter(
    (line) => !(line.kind === "click" && isTextField(lookUp(line, shown))),
  );
  const steps: PlanStep[] = [];
  for (const line of planned.slice(0, MAX_PLAN_STEPS)) {
    const step = toStep(line, shown);
    if (!step) break;
    steps.push(step);
  }
  const stuck = lines.find((line) => line.kind === "stuck");
  const reason = stuck?.name ?? "";
  if (lines[0]?.kind !== "done") {
    const complete = closed && steps.length === planned.length;
    return { done: false, steps, reason, ...(complete ? { complete } : {}) };
  }
  return { done: true, proof: lines.flatMap(toProof), steps, reason };
}
