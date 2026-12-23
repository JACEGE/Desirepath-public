import type { Candidate, PlanStep } from "@desirepath/core";
import { shareWord } from "@desirepath/decision";
import type { DenialLog } from "./DenialLog.js";
import { pressOffer } from "./pressCandidates.js";
import type { Observation } from "./StateObserver.js";
import { confidentText } from "./vision/visibleText.js";

/**
 * What a planned step may act on: DOM controls and pixel-detected ones whose caption was read for
 * sure, by that caption; not those denied in this run. Unreadable ones are left to the vision
 * rung, which looks at them before clicking.
 */
export function planCandidates(observation: Observation, denials: DenialLog): Candidate[] {
  return observation.candidates.flatMap((c) => {
    if (denials.isDenied(c)) return [];
    if (c.source !== "vision") return [c];
    const name = confidentText(c);
    return name === undefined ? [] : [{ ...c, role: "button", name }];
  });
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
  const alike = current.candidates.filter((c) => c.role === meant.role);
  const same = alike.find((c) => c.locator === meant.locator);
  if (same?.context === meant.context && same) return same;
  // An earlier step took one of several equal controls away: the numbers in the locators moved.
  const twin = alike.filter((c) => c.name === meant.name && c.context === meant.context);
  return (twin.length === 1 ? twin[0] : undefined) ?? same ?? renamed(meant, planned, alike);
}

/** An earlier step changed the element's label ("Cart, empty" to "Cart, 1 item"): the only new one like it. */
function renamed(
  meant: Candidate,
  planned: Observation,
  alike: readonly Candidate[],
): Candidate | undefined {
  const before = new Set(planned.candidates.map((c) => c.locator));
  const fresh = alike.filter((c) => !before.has(c.locator) && shareWord(meant.name, c.name));
  return fresh.length === 1 ? fresh[0] : undefined;
}

/** Several elements carry exactly this name: looking again will not tell which one is meant. */
export function isAmbiguous(step: PlanStep, candidates: readonly Candidate[]): boolean {
  const wanted = step.target.toLowerCase();
  return candidates.filter((c) => c.name.toLowerCase() === wanted).length > 1;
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
