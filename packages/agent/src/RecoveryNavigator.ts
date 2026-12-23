import { type StateFingerprint, sameState } from "@desirepath/core";
import { RoutePlanner } from "@desirepath/memory";
import type { EdgeRunner } from "./EdgeRunner.js";
import type { Observation, StateObserver } from "./StateObserver.js";
import type { StepActor } from "./StepActor.js";
import { type RecoveryTarget, irreversibleStep } from "./recoveryTargets.js";
import type { RunStore } from "./privacy/PrivateStore.js";

export type NavigatorParts = {
  actor: Pick<StepActor, "act">;
  observer: Pick<StateObserver, "observe">;
  runner: Pick<EdgeRunner, "run">;
  store: Pick<RunStore, "loadGraph">;
};

/**
 * Takes the page back to a recovery target and checks the result: a goto to its stable URL, or else
 * the planned route from where the page is now (never through an irreversible step). Returns the
 * observation when the page really is in the target state, otherwise undefined.
 */
export class RecoveryNavigator {
  constructor(private readonly parts: NavigatorParts) {}

  async goTo(target: RecoveryTarget, signal: AbortSignal): Promise<Observation | undefined> {
    const observation =
      target.url === undefined
        ? await this.viaRoute(target.state, signal)
        : await this.viaUrl(target.url, signal);
    return observation && sameState(observation.state, target.state) ? observation : undefined;
  }

  private async viaUrl(url: string, signal: AbortSignal): Promise<Observation | undefined> {
    const outcome = await this.parts.actor.act({ exec: { kind: "goto", url }, role: "" }, signal);
    return outcome.ok ? this.parts.observer.observe(signal) : undefined;
  }

  private async viaRoute(
    to: StateFingerprint,
    signal: AbortSignal,
  ): Promise<Observation | undefined> {
    let observation = await this.parts.observer.observe(signal);
    const planner = new RoutePlanner(this.parts.store.loadGraph());
    const route = planner.planTo(observation.state, to);
    if (!route || route.steps.some(irreversibleStep)) return undefined;
    for (const edge of route.steps) {
      const run = await this.parts.runner.run({ edge, observation }, signal);
      if (run.kind !== "done") return undefined;
      observation = await this.parts.observer.observe(signal);
      if (!sameState(observation.state, edge.to)) return undefined;
    }
    return observation;
  }
}
