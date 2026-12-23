import type { Candidate, PlanStep } from "@desirepath/core";
import type { DenialLog } from "./DenialLog.js";
import type { Observation } from "./StateObserver.js";
import { pressOffer } from "./pressCandidates.js";

/**
 * What a planned step may act on: DOM controls not denied in this run. Pixel-detected ones are left
 * to the vision rung, which looks at them before clicking.
 */
export function planCandidates(observation: Observation, denials: DenialLog): Candidate[] {
  return observation.candidates.filter((c) => c.source !== "vision" && !denials.isDenied(c));
}

/**
 * The element a planned candidateId means on the page open now. Ids are renumbered on every
 * perceive, so after the planned observation it is found by locator and role, on the same URL only.
 */
export function relocate(
  step: PlanStep,
  planned: Observation,
  current: Observation,
): Candidate | undefined {
  const meant = planned.candidates.find((c) => c.id === step.candidateId);
  if (!meant) return undefined;
  if (current === planned) return meant;
  if (current.url !== planned.url) return undefined;
  return current.candidates.find((c) => c.locator === meant.locator && c.role === meant.role);
}

/** The "press Enter" offers of every text field that holds text. */
export function pressOffers(candidates: readonly Candidate[]): Candidate[] {
  return candidates.map(pressOffer).filter((c): c is Candidate => c !== undefined);
}

/** The offer a press step plainly means: the field it identifies, names, or the one just filled. */
export function pressField(args: {
  step: PlanStep;
  offers: readonly Candidate[];
  identified: Candidate | undefined;
  justFilled: (field: Candidate) => boolean;
}): Candidate | undefined {
  const { step, offers, identified } = args;
  const named = offers.filter((c) => c.name.toLowerCase() === step.target.toLowerCase());
  return (
    offers.find((c) => c.locator === identified?.locator && c.role === identified.role) ??
    (named.length === 1 ? named[0] : undefined) ??
    offers.find(args.justFilled)
  );
}
