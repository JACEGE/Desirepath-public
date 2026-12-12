import type { Action, ActionTarget, Candidate, Transition } from "@desirepath/core";
import { normalizeName } from "@desirepath/memory";
import { irreversibleLabel } from "./irreversible.js";
import type { ExecStep } from "./Executor.js";

/**
 * Finds the live element for a stored target: same locator first, else same role + name, else the
 * one element with the same role and fingerprint-normalized name (digits -> #, e.g. "Cart (0)" vs
 * "Cart (1)"); an ambiguous normalized match is no match.
 */
export function findCandidate(
  candidates: readonly Candidate[],
  target: ActionTarget,
): Candidate | undefined {
  const exact =
    candidates.find((c) => c.locator === target.locator && c.role === target.role) ??
    candidates.find((c) => c.role === target.role && c.name === target.name);
  if (exact) return exact;
  // A visual control the model read as a purchase/payment/deletion is only ever matched exactly:
  // a looser match could land on another control, and only the model can look at the live page.
  if (isVisualTarget(target) && irreversibleLabel(target)) return undefined;
  const wanted = normalizeName(target.name);
  const similar = candidates.filter(
    (c) => c.role === target.role && normalizeName(c.name) === wanted,
  );
  if (similar.length === 1) return similar[0];
  return isVisualTarget(target) ? onlyVisual(candidates) : undefined;
}

/** A stored detector-box target (`xy=` locator): neither its position nor its region signature is stable. */
export function isVisualTarget(target: { locator: string }): boolean {
  return target.locator.startsWith("xy=");
}

/**
 * The detector's box around the same control shifts with the layout (a notice above the frame, a
 * different crop) so xy and region signature of a stored box rarely match exactly. When the live
 * page offers exactly one visual candidate it is the control (replay verifies the resulting state);
 * several are ambiguous and mean no match.
 */
function onlyVisual(candidates: readonly Candidate[]): Candidate | undefined {
  const visual = candidates.filter((c) => c.source === "vision");
  return visual.length === 1 ? visual[0] : undefined;
}

const PLACEHOLDER = /^%([A-Za-z][A-Za-z0-9_]*)%$/;

/** Real value for a stored `%name%` placeholder; undefined when it is unknown. */
export function placeholderValue(
  placeholder: string | undefined,
  variables: Readonly<Record<string, string>>,
): string | undefined {
  const name = placeholder === undefined ? undefined : PLACEHOLDER.exec(placeholder)?.[1];
  return name === undefined ? undefined : variables[name];
}

/** Builds the executable step for a stored element action against the live candidate. */
export function elementExec(
  action: Extract<Action, { target: ActionTarget }>,
  candidate: Candidate,
  value: string | undefined,
): ExecStep {
  return action.kind === "click"
    ? { kind: "click", locator: candidate.locator }
    : { kind: action.kind, locator: candidate.locator, value: value ?? "" };
}

/** A stored click/fill on a detector box (`xy=` locator): replaying it needs the live boxes. */
export function isVisualEdge(edge: Transition): boolean {
  return "target" in edge.action && isVisualTarget(edge.action.target);
}
