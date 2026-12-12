import { dropAmbiguousUrls, isStableUrl, stateKey, type StateUrl } from "@desirepath/memory";
import type { Observation } from "./StateObserver.js";

/** First stable URL seen per state during one run; persisted afterwards as the basis of goto shortcuts. */
export class StateUrlLog {
  private readonly urls = new Map<string, StateUrl>();

  note(observation: Pick<Observation, "state" | "url">): void {
    const key = stateKey(observation.state);
    if (this.urls.has(key) || !isStableUrl(observation.url)) return;
    this.urls.set(key, { state: observation.state, url: observation.url });
  }

  /** The stable URL a state was first seen at, unless that URL also identified other states. */
  urlOf(state: StateUrl["state"]): string | undefined {
    const known = dropAmbiguousUrls(this.entries());
    return known.find((e) => stateKey(e.state) === stateKey(state))?.url;
  }

  entries(): StateUrl[] {
    return [...this.urls.values()];
  }
}
