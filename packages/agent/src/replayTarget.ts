import type { Action, ActionTarget, Candidate, Transition } from "@desirepath/core";
import { normalizeName } from "@desirepath/memory";
import { irreversibleLabel, irreversibleText } from "./irreversible.js";
import type { ExecStep } from "./Executor.js";
import { hasLetters, sameText, textOf } from "./vision/visibleText.js";

/**
 * Finds the live element for a stored target. DOM targets: same locator first, else same role +
 * name, else the one element with the same role and fingerprint-normalized name (digits -> #, e.g.
 * "Cart (0)" vs "Cart (1)"); an ambiguous normalized match is no match. Visual targets: see
 * `findVisual`.
 */
export function findCandidate(
  candidates: readonly Candidate[],
  target: ActionTarget,
): Candidate | undefined {
  if (isVisualTarget(target)) return findVisual(candidates, target);
  const named = candidates.filter((c) => c.role === target.role && !c.nameFrom);
  const exact =
    candidates.find((c) => c.locator === target.locator && c.role === target.role) ??
    named.find((c) => c.name === target.name && c.name !== "");
  // Elements without a name of their own are only the same where the locator says so.
  if (exact || target.name === "") return exact;
  const wanted = normalizeName(target.name);
  const similar = named.filter((c) => normalizeName(c.name) === wanted);
  return similar.length === 1 ? similar[0] : undefined;
}

/** A stored detector-box target (`xy=` locator): neither its position nor its region signature is stable. */
export function isVisualTarget(target: { locator: string }): boolean {
  return target.locator.startsWith("xy=");
}

/**
 * A stored detector box is the live one when it sits at the same place with the same look (locator
 * or region name) and does not read differently now. Boxes move with the layout, so otherwise the
 * control is the one live visual candidate whose OCR text equals the stored text (normalized; for a
 * control that reads as irreversible, equal as read). Without readable text on either side, or
 * with several equal texts, nothing matches and the cascade looks at the page: a lone visual box is
 * not evidence of being the same control.
 */
function findVisual(candidates: readonly Candidate[], target: ActionTarget): Candidate | undefined {
  const wanted = target.visibleText;
  const visual = candidates.filter((c) => c.source === "vision");
  const exact =
    visual.find((c) => c.locator === target.locator && c.role === target.role) ??
    visual.find((c) => c.role === target.role && c.name === target.name);
  if (exact) {
    const seen = textOf(exact);
    const changed = wanted !== undefined && seen !== undefined && !sameText(wanted, seen);
    return changed ? undefined : exact;
  }
  if (wanted === undefined || !hasLetters(wanted)) return undefined;
  const asRead = irreversibleLabel(target) !== undefined || irreversibleText(wanted) !== undefined;
  const same = visual.filter((c) => {
    const text = textOf(c);
    return text !== undefined && sameText(wanted, text, asRead);
  });
  return same.length === 1 ? same[0] : undefined;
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
  const at = { locator: candidate.locator, elementId: candidate.id };
  return action.kind === "click" || action.kind === "press"
    ? { kind: action.kind, ...at }
    : { kind: action.kind, ...at, value: value ?? "" };
}

/** A stored click/fill on a detector box (`xy=` locator): replaying it needs the live boxes. */
export function isVisualEdge(edge: Transition): boolean {
  return "target" in edge.action && isVisualTarget(edge.action.target);
}
