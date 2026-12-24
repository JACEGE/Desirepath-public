import type { Candidate, DecidedBy, HistoryEntry, PlanStep, StepGrounder } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import type { DenialLog } from "./DenialLog.js";
import type { LoopGuard } from "./LoopGuard.js";
import { waitForChange } from "./pageChange.js";
import { isAmbiguous, planCandidates, pressField, pressOffers, relocate } from "./planTarget.js";
import type { Observation, StateObserver } from "./StateObserver.js";
import { verbatimGoal } from "./verbatimGoal.js";

export type ElementStep = PlanStep & { kind: Exclude<HistoryEntry["kind"], "wait"> };

/** `candidate` as perceived, so a visual one still counts as visual for the gate. */
export type Target = { candidate: Candidate; decidedBy: DecidedBy };

export type Search = {
  step: ElementStep;
  /** The observation the plan was made on, and the current one. */
  planned: Observation;
  current: Observation;
  guard: LoopGuard;
  /** Called once when the page as it is lacks the element, before it is looked at again. */
  onMissing?: ((current: Observation, step: ElementStep, why?: string) => void) | undefined;
};

/** `why` = what keeps an element that is not found from being used, when that is known. */
type Found = { current: Observation; target: Target | null; why?: string | undefined };

export type PlanStepLocatorParts = {
  observer: Pick<StateObserver, "observe" | "enrich" | "hasBlindSpots" | "coveredBy">;
  grounder: StepGrounder;
  denials: DenialLog;
  /** The goal as the user wrote it. */
  task: string;
  logger: Logger;
};

const DISABLED = "is disabled on this page";

/** How often a page that keeps changing is searched for a step's element. */
const MAX_SEARCHES = 3;

/** The page shows this choice, but does not offer it now. */
function isDisabled(step: PlanStep, { candidates, page }: Observation): boolean {
  const wanted = step.target.toLowerCase();
  if (candidates.some((c) => c.name.toLowerCase() === wanted)) return false;
  return (page?.unavailable ?? []).some((shown) => shown.toLowerCase().startsWith(`${wanted} (`));
}

/** Finds the element a planned step means: in the DOM, by its caption in the pixels, or a moment later. */
export class PlanStepLocator {
  constructor(private readonly parts: PlanStepLocatorParts) {}

  async find(args: Search, signal: AbortSignal): Promise<Found> {
    let { current } = args;
    let why: string | undefined;
    for (let search = 1; ; search++) {
      const target = await this.locate({ ...args, current }, signal);
      if (target || search === MAX_SEARCHES) return { current, target, why };
      const seen = await this.look({ ...args, current }, signal);
      if (seen?.target) return seen;
      current = seen?.current ?? current;
      if (isAmbiguous(args.step, current.candidates)) return { current, target };
      why = await this.obstacle(args, current);
      if (search === 1) args.onMissing?.(current, args.step, why);
      const changed = await waitForChange(this.parts.observer, current, signal);
      if (!changed) return { current, target, why };
      current = changed;
    }
  }

  /** Controls under a dialog are not listed: a model asking for one has to know that it is there. */
  private async obstacle(
    { step, planned }: Search,
    current: Observation,
  ): Promise<string | undefined> {
    if (isDisabled(step, current)) return DISABLED;
    const meant = planned.candidates.find((c) => c.id === step.candidateId);
    const { kind, target } = step;
    return this.parts.observer.coveredBy({ kind, name: target, locator: meant?.locator });
  }

  /** Once per page: reads what the DOM does not show, when there is such a place. */
  private async look(
    args: Search,
    signal: AbortSignal,
  ): Promise<{ current: Observation; target: Target | null } | null> {
    const { observer } = this.parts;
    if (args.step.kind !== "click" || !(await observer.hasBlindSpots(args.current))) return null;
    const current = await observer.enrich(args.current, signal);
    return { current, target: await this.locate({ ...args, current }, signal) };
  }

  private async locate(args: Search, signal: AbortSignal): Promise<Target | null> {
    const { step, planned, current, guard } = args;
    // The ranker would take whatever else comes near it.
    if (isDisabled(step, current)) return null;
    const identified = relocate(step, planned, current);
    const all = planCandidates(current, this.parts.denials);
    if (step.kind !== "press") return this.ground(args, { candidates: all, identified }, signal);
    const offers = pressOffers(all);
    const field = pressField({
      step,
      offers,
      identified,
      justFilled: (c) => guard.history.justFilled(current, c),
    });
    if (field) return { candidate: field, decidedBy: "llm" };
    return this.ground(args, { candidates: offers, identified: undefined }, signal);
  }

  private async ground(
    args: Search,
    on: { candidates: Candidate[]; identified: Candidate | undefined },
    signal: AbortSignal,
  ): Promise<Target | null> {
    const { step, current, guard } = args;
    const known = on.candidates.find((c) => c.id === on.identified?.id);
    const request = {
      step: { ...step, candidateId: known?.id ?? null, target: known?.name || step.target },
      goal: verbatimGoal(this.parts.task),
      candidates: on.candidates,
      history: guard.history.recent(),
    };
    try {
      const grounding = await this.parts.grounder.ground(request, signal);
      if (!grounding) return null;
      const { candidateId: id, decidedBy } = grounding;
      const candidate =
        current.candidates.find((c) => c.id === id) ?? on.candidates.find((c) => c.id === id);
      return candidate ? { candidate, decidedBy } : null;
    } catch (error) {
      if (signal.aborted) throw error;
      this.parts.logger.warn("grounding failed", { error: String(error) });
      return null;
    }
  }
}
