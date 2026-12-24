import type { Action, ActionTarget, Candidate, RowHash, Transition } from "@desirepath/core";
import { normalizeName } from "@desirepath/memory";
import { irreversibleLabel, irreversibleText } from "./irreversible.js";
import type { ExecStep } from "./Executor.js";
import { calledName, frameOf } from "./knownPlace.js";
import { hasLetters, sameText, textOf } from "./vision/visibleText.js";

export type Known = { candidate: Candidate; sure: boolean } | { why: string };

const NOT_TOLD_APART = "nothing tells which of several equal controls was learned";
const ROW_GONE = "the row of the learned control is not on this page";

export function findCandidate(
  candidates: readonly Candidate[],
  target: ActionTarget,
): Candidate | undefined {
  const known = findKnown(candidates, target);
  return known && "candidate" in known ? known.candidate : undefined;
}

export function findKnown(
  candidates: readonly Candidate[],
  target: ActionTarget,
): Known | undefined {
  if (isVisualTarget(target)) {
    const candidate = findVisual(candidates, target);
    return candidate && { candidate, sure: true };
  }
  const equal = equalControls(candidates, target);
  const [first] = equal;
  if (!first) return undefined;
  if (target.rowHash) return findInRow(equal, target);
  if (equal.length > 1 || first.rowHash) return { why: NOT_TOLD_APART };
  const hasOwnName = first.name !== "" && !first.nameFrom;
  const isThere = hasOwnName || first.locator === target.locator;
  return isThere ? { candidate: first, sure: true } : undefined;
}

function equalControls(
  candidates: readonly Candidate[],
  { role, name, locator }: ActionTarget,
): Candidate[] {
  const ofRole = candidates.filter((c) => c.role === role);
  const exact = ofRole.filter((c) => calledName(c) === name);
  const wanted = normalizeName(name);
  const similar = ofRole.filter((c) => !c.nameFrom && normalizeName(c.name) === wanted);
  const called = exact.length > 0 || name === "" ? exact : similar;
  const inFrame = called.filter((c) => frameOf(c.locator) === frameOf(locator));
  return inFrame.length > 0 ? inFrame : called;
}

function findInRow(equal: readonly Candidate[], { name, rowHash }: ActionTarget): Known {
  const reading = (kind: keyof RowHash): Candidate | undefined => {
    const wanted = rowHash?.[kind];
    const found = equal.filter((c) => wanted !== undefined && c.rowHash?.[kind] === wanted);
    return found.length === 1 ? found[0] : undefined;
  };
  const same = reading("read");
  const candidate = same ?? reading("unnumbered");
  if (!candidate) return { why: rowHash?.read === undefined ? NOT_TOLD_APART : ROW_GONE };
  return { candidate, sure: same !== undefined && calledName(candidate) === name };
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
