import type { Page } from "playwright";
import type { Candidate, Perceiver, StateFingerprint } from "@desirepath/core";
import { fingerprintState } from "@desirepath/memory";
import type { StateUrlLog } from "./StateUrlLog.js";

export type Observation = {
  candidates: Candidate[];
  state: StateFingerprint;
  url: string;
  /**
   * Whole-screenshot signature, set when the page was perceived visually. NOT part of the state
   * fingerprint (pixels flicker); the loop guard only compares it to see that a click did something.
   */
  frame?: string;
};

/** A perceiver that may know the pixel signature of what it just perceived (FallbackPerceiver). */
export type FrameAware = { frameSignature?(): string | undefined };

/** perceive + fingerprint: the agent's view of "where am I". Optionally logs each state's URL. */
export class StateObserver {
  constructor(
    private readonly page: Page,
    private readonly perceiver: Perceiver & FrameAware,
    private readonly urls?: StateUrlLog,
  ) {}

  async observe(signal: AbortSignal): Promise<Observation> {
    const candidates = await this.perceiver.perceive(this.page, signal);
    const url = this.page.url();
    const frame = this.perceiver.frameSignature?.();
    const observation: Observation = {
      candidates,
      state: fingerprintState(url, candidates),
      url,
      ...(frame === undefined ? {} : { frame }),
    };
    this.urls?.note(observation);
    return observation;
  }
}
