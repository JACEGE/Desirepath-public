import type { Page } from "playwright";
import type { Candidate, PageEvidence, Perceiver, StateFingerprint } from "@desirepath/core";
import { fingerprintState } from "@desirepath/memory";
import { collectEvidence, linkOrigins } from "@desirepath/perception";
import { type HiddenElement, coveredBy, findHidden } from "./coveredBy.js";
import { stopAtHumanCheck } from "./humanCheck.js";
import type { PageLog } from "./done/PageLog.js";
import { hashPath, hashRows } from "./knownPlace.js";
import { maskDeep } from "./privacy/maskDeep.js";
import type { ValueMask } from "./script/ValueMask.js";
import type { StateUrlLog } from "./StateUrlLog.js";
import type { StepClock } from "./StepClock.js";

export type Observation = {
  candidates: Candidate[];
  /** Fingerprint of the page as the DOM (or, on DOM-less pages, the detector) sees it; visual extras are not in it. */
  state: StateFingerprint;
  url: string;
  pathHash?: string;
  /** URL, title and visible text; not part of the fingerprint. */
  page?: PageEvidence;
  /**
   * Whole-screenshot signature, set when the page was perceived visually. NOT part of the state
   * fingerprint (pixels flicker); the loop guard only compares it to see that a click did something.
   */
  frame?: string;
  /** Hybrid perception already ran on this observation (visual candidates added if there were any). */
  enriched?: boolean;
};

/** A perceiver that may know the pixel signature of what it just perceived and add visual candidates. */
export type Augmenting = {
  frameSignature?(): string | undefined;
  augment?(
    page: Page,
    candidates: readonly Candidate[],
    signal: AbortSignal,
  ): Promise<readonly Candidate[]>;
  hasBlindSpots?(page: Page, candidates: readonly Candidate[]): Promise<boolean>;
};

export type StateObserverOptions = {
  urls?: StateUrlLog;
  /** Remembers what the pages looked like at first. */
  pages?: PageLog;
  /** Run hybrid perception in observe() (the decision loop). Replay leaves it off and calls enrich() on demand. */
  hybrid?: boolean;
  /** Hides variable values in the options of selects, which models get to read. */
  mask?: ValueMask;
  clock?: Pick<StepClock, "during">;
};

/** perceive + fingerprint: the agent's view of "where am I". Optionally logs each state's URL. */
export class StateObserver {
  constructor(
    private readonly page: Page,
    private readonly perceiver: Perceiver & Augmenting,
    private readonly options: StateObserverOptions = {},
  ) {}

  /** Throws HumanCheckError when the site asks for proof of a human. */
  observe(signal: AbortSignal): Promise<Observation> {
    const look = this.look(signal);
    return this.options.clock?.during("look", look) ?? look;
  }

  private async look(signal: AbortSignal): Promise<Observation> {
    const [perceived, page] = await Promise.all([
      this.perceiver.perceive(this.page, signal),
      collectEvidence(this.page),
    ]);
    const candidates = hashRows(this.masked(perceived));
    const url = this.page.url();
    const frame = this.perceiver.frameSignature?.();
    const observation: Observation = {
      candidates,
      state: fingerprintState(url, candidates),
      url,
      pathHash: hashPath(url, this.options.mask),
      ...(page === undefined ? {} : { page }),
      ...(frame === undefined ? {} : { frame }),
    };
    await stopAtHumanCheck(this.page, observation);
    this.options.urls?.note(observation);
    this.options.pages?.note(observation);
    return this.options.hybrid ? this.enrich(observation, signal) : observation;
  }

  private masked(candidates: Candidate[]): Candidate[] {
    const { mask } = this.options;
    if (!mask) return candidates;
    return candidates.map((perceived) => {
      const c = perceived.row ? { ...perceived, row: maskDeep(mask, perceived.row) } : perceived;
      if (!c.options) return c;
      const options = mask.options(c.options);
      const chosen = c.nameFrom === "choice" && options.chosen;
      return { ...c, options, ...(chosen ? { name: chosen.text } : {}) };
    });
  }

  /** What lies over an element that is not offered although the page has it; undefined when nothing does. */
  async coveredBy(element: HiddenElement): Promise<string | undefined> {
    const target = await findHidden(this.page, element);
    const why = target && (await coveredBy(target));
    return why && (this.options.mask?.text(why) ?? why);
  }

  /** Whether the page has controls that no candidate stands for yet. */
  async hasBlindSpots(observation: Observation): Promise<boolean> {
    if (observation.enriched) return false;
    return (await this.perceiver.hasBlindSpots?.(this.page, observation.candidates)) ?? false;
  }

  /** The origins the page that is open now links to. */
  linkOrigins(): Promise<string[]> {
    return linkOrigins(this.page);
  }

  /**
   * Adds the visual candidates DOM perception cannot see (hybrid perception). The fingerprint stays
   * the DOM one, so replay needs no detector to recognize a known state. Idempotent.
   */
  async enrich(observation: Observation, signal: AbortSignal): Promise<Observation> {
    if (observation.enriched || !this.perceiver.augment) return observation;
    const all = await this.perceiver.augment(this.page, observation.candidates, signal);
    if (all === observation.candidates) return { ...observation, enriched: true };
    const frame = this.perceiver.frameSignature?.();
    return {
      ...observation,
      candidates: [...all],
      enriched: true,
      ...(frame === undefined ? {} : { frame }),
    };
  }
}
