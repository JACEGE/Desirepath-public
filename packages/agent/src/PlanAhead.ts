import type { PlanResult } from "@desirepath/core";
import type { Observation } from "./StateObserver.js";

/** The plan, or why there is none. */
export type Planned = PlanResult | string;

/**
 * A plan asked for while a missing element is still being looked for. Looking again and planning
 * again take about as long, so when the element does not turn up, no time was lost; when it does, or
 * the page moved on, the answer is dropped.
 */
export class PlanAhead {
  private asked: { on: Observation; plan: Promise<Planned>; stop: AbortController } | undefined;

  start(
    on: Observation,
    signal: AbortSignal,
    ask: (signal: AbortSignal) => Promise<Planned>,
  ): void {
    this.drop();
    const stop = new AbortController();
    const plan = ask(AbortSignal.any([signal, stop.signal]));
    // Nobody may be listening any more when it fails.
    plan.catch(() => undefined);
    this.asked = { on, plan, stop };
  }

  /** The plan made for exactly this observation, once. */
  take(on: Observation): Promise<Planned> | undefined {
    const { asked } = this;
    if (asked?.on !== on) {
      this.drop();
      return undefined;
    }
    this.asked = undefined;
    return asked.plan;
  }

  drop(): void {
    this.asked?.stop.abort();
    this.asked = undefined;
  }
}
