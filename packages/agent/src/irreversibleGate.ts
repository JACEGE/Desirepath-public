import type { Action, Candidate } from "@desirepath/core";
import {
  commits,
  irreversibleLabel,
  irreversibleReason,
  irreversibleText,
} from "./irreversible.js";
import { isVisualTarget } from "./replayTarget.js";
import { hasLetters, textOf } from "./vision/visibleText.js";

/** Reason given for a click on a pixel-detected control nobody could read. */
export const UNLABELED = "visual control without a readable label";

/** A label is usable when it has at least two letters or digits. */
export function usableLabel(label: string | undefined): boolean {
  return hasLetters(label);
}

/** Reason given for Enter in a field whose form has a submit control nobody could read. */
export const UNNAMED_SUBMIT = "form submit control without a readable label";

type Clicked = Pick<Candidate, "name" | "source" | "locator" | "visibleText" | "form">;

/**
 * Enter in a text field submits its form, so it is judged like a click on the form's submit
 * controls: the field's own name and every submit control's name count, and a submit control with
 * no readable name fails closed. A field outside a <form> is only judged by its own name.
 */
function pressRisk(field: Clicked): string | undefined {
  const submits = field.form?.submits ?? [];
  const phrase = irreversibleReason(field) ?? submits.map(irreversibleText).find((p) => p);
  if (phrase !== undefined) return phrase;
  return submits.some((name) => !usableLabel(name)) ? UNNAMED_SUBMIT : undefined;
}

/**
 * Why a click (or Enter in a text field, see pressRisk) needs confirmation, or undefined when it may run. Independent sources, any one is
 * enough: the candidate's own name (DOM controls), the model's label stored in the target and the
 * text the local OCR read in the control's box (visual controls). A visual click with neither a
 * usable label nor readable OCR text fails closed: nothing is known about what it does.
 */
export function clickRisk(action: Action, candidate: Clicked): string | undefined {
  if (action.kind === "press") return pressRisk(candidate);
  if (action.kind !== "click") return undefined;
  const { target } = action;
  const phrase =
    irreversibleReason(candidate) ??
    irreversibleLabel(target) ??
    irreversibleText(candidate.visibleText?.text) ??
    irreversibleText(target.visibleText);
  if (phrase !== undefined) return phrase;
  const visual = candidate.source === "vision" || isVisualTarget(candidate);
  const readable = usableLabel(target.label) || textOf(candidate) !== undefined;
  return visual && !readable ? UNLABELED : undefined;
}

/** A step to get right the first time: what needs confirmation, and what commits to a choice. */
export function isFinal(action: Action, candidate: Clicked): boolean {
  if (clickRisk(action, candidate) !== undefined) return true;
  if (action.kind === "press") return (candidate.form?.submits ?? []).some(commits);
  return action.kind === "click" && [candidate.name, action.target.label ?? ""].some(commits);
}

/**
 * Stored edges the replayer must not click without a model looking at the live page: a visual click
 * that has neither a usable label nor stored text (an old edge). Returns the hand-off reason.
 */
export function needsLiveLook(action: Action): string | undefined {
  if (action.kind !== "click" || !isVisualTarget(action.target)) return undefined;
  const { label, visibleText } = action.target;
  return usableLabel(label) || hasLetters(visibleText) ? undefined : `stored ${UNLABELED}`;
}
