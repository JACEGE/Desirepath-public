import type { Action, Candidate } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import {
  type ConfirmFn,
  irreversibleLabel,
  irreversibleReason,
  isConfirmed,
} from "./irreversible.js";
import { isVisualTarget } from "./replayTarget.js";

/** Reason given for a click on a pixel-detected control nobody could read. */
export const UNLABELED = "visual control without a readable label";

/** A label is usable when it has at least two letters or digits. */
export function usableLabel(label: string | undefined): boolean {
  return (label?.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 2;
}

/**
 * Why a click needs confirmation, or undefined when it may run. Two sources: the candidate's own
 * name (DOM controls) and the model's label stored in the target (visual controls). A visual click
 * with no usable label fails closed: nothing is known about what it does.
 */
export function clickRisk(
  action: Action,
  candidate: Pick<Candidate, "name" | "source" | "locator">,
): string | undefined {
  if (action.kind !== "click") return undefined;
  const { target } = action;
  const phrase = irreversibleReason(candidate) ?? irreversibleLabel(target);
  if (phrase !== undefined) return phrase;
  const visual = candidate.source === "vision" || isVisualTarget(candidate);
  return visual && !usableLabel(target.label) ? UNLABELED : undefined;
}

/**
 * The one irreversible-action gate (decision loop, replay, recovery routes): asks `confirm`
 * (denied when absent) before a risky click and logs the outcome.
 */
export async function gateClick(args: {
  action: Action;
  candidate: Candidate;
  confirm: ConfirmFn | undefined;
  logger: Logger;
  phase: "step" | "replay";
}): Promise<boolean> {
  const why = clickRisk(args.action, args.candidate);
  if (why === undefined) return true;
  const ok = await isConfirmed(args.action, args.confirm);
  args.logger.warn(`irreversible ${args.phase} click "${why}" ${ok ? "confirmed" : "denied"}`, {
    candidate: args.candidate.name,
  });
  return ok;
}

/**
 * Stored edges the replayer must not click without a model looking at the live page: a visual click
 * that has no usable label (an old edge), or (`moved`) one labeled irreversible whose control was not
 * found exactly. Returns the hand-off reason.
 */
export function needsLiveLook(action: Action, moved = false): string | undefined {
  if (action.kind !== "click" || !isVisualTarget(action.target)) return undefined;
  if (!moved) return usableLabel(action.target.label) ? undefined : `stored ${UNLABELED}`;
  return irreversibleLabel(action.target) ? "irreversible visual control moved" : undefined;
}
