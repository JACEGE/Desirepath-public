import type { Observation } from "../StateObserver.js";

/** What the run saw first: at its very start, and of every address it came to. Shared by a run's observers. */
export class PageLog {
  private start: Observation | undefined;
  private readonly byUrl = new Map<string, Observation>();

  note(observation: Observation): void {
    this.start ??= observation;
    if (!this.byUrl.has(observation.url)) this.byUrl.set(observation.url, observation);
  }

  get atStart(): Observation | undefined {
    return this.start;
  }

  firstSight(url: string): Observation | undefined {
    return this.byUrl.get(url);
  }
}
