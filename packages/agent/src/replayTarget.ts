import type { Action, ActionTarget, Candidate } from "@desirepath/core";
import { normalizeName } from "@desirepath/memory";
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
  const wanted = normalizeName(target.name);
  const similar = candidates.filter(
    (c) => c.role === target.role && normalizeName(c.name) === wanted,
  );
  return similar.length === 1 ? similar[0] : undefined;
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
