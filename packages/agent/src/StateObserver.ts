import type { Page } from "playwright";
import type { Candidate, Perceiver, StateFingerprint } from "@desirepath/core";
import { fingerprintState } from "@desirepath/memory";
import type { StateUrlLog } from "./StateUrlLog.js";

export type Observation = {
  candidates: Candidate[];
  state: StateFingerprint;
  url: string;
};

/** perceive + fingerprint: the agent's view of "where am I". Optionally logs each state's URL. */
export class StateObserver {
  constructor(
    private readonly page: Page,
    private readonly perceiver: Perceiver,
    private readonly urls?: StateUrlLog,
  ) {}

  async observe(signal: AbortSignal): Promise<Observation> {
    const candidates = await this.perceiver.perceive(this.page, signal);
    const url = this.page.url();
    const observation = { candidates, state: fingerprintState(url, candidates), url };
    this.urls?.note(observation);
    return observation;
  }
}
