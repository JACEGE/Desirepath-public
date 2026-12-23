import { type Goal, type Transition, transitionKey } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import { RoutePlanner, stateKey } from "@desirepath/memory";
import type { LoopStart } from "./StepLoop.js";
import type { LoopOutcome } from "./RunResult.js";
import type { RecoveryNavigator } from "./RecoveryNavigator.js";
import type { StateUrlLog } from "./StateUrlLog.js";
import { avoidKey } from "./candidateKeys.js";
import { type RecoveryTarget, recoveryTargets } from "./recoveryTargets.js";
import type { RunStore } from "./privacy/PrivateStore.js";

export type RecoveryPolicyOptions = {
  maxAttempts: number;
  /** Loop steps allowed in the whole run (config.maxSteps), shared by all attempts. */
  maxSteps: number;
  /** URL the page was on when the run started. */
  entryUrl: string;
  urls: Pick<StateUrlLog, "urlOf">;
  navigator: Pick<RecoveryNavigator, "goTo">;
  store: Pick<RunStore, "loadGraph" | "recordOutcome">;
  logger: Logger;
};

export type RecoveryDecision =
  /** `index`: how many steps of the trail still count; the rest was the dead end. */
  | { kind: "retry"; start: LoopStart; target: string; index: number }
  | { kind: "skip"; why: string };

/**
 * When the loop is stuck: pick the latest known-good state of this run (stable URL / planned route,
 * else the entry URL), go back, verify the fingerprint and hand the loop a fresh start that avoids
 * the dead end. Refuses to go back past an irreversible step (docs/decisions/006-recovery.md).
 */
export class RecoveryPolicy {
  /** Shared with every loop of the run: no-effect/failed candidates and dead-end entries. */
  readonly carry = { blocked: new Set<string>(), avoid: new Set<string>() };
  private attempts = 0;
  private readonly deadEnds = new Set<string>();

  constructor(private readonly o: RecoveryPolicyOptions) {}

  get made(): number {
    return this.attempts;
  }

  async recover(args: {
    goal: Goal;
    trail: readonly Transition[];
    outcome: LoopOutcome;
    loopSteps: number;
    signal: AbortSignal;
  }): Promise<RecoveryDecision> {
    const { trail, outcome, signal } = args;
    const remaining = this.o.maxSteps - args.loopSteps;
    const current = outcome.final?.state ?? trail.at(-1)?.to;
    if (this.attempts >= this.o.maxAttempts) return skip(`${this.attempts} attempts used`);
    if (remaining <= 0) return skip("step budget used up");
    if (!current || trail.length === 0) return skip("no step was taken, nothing to go back to");
    const choice = recoveryTargets({
      trail,
      current,
      deadEnds: this.deadEnds,
      entryUrl: this.o.entryUrl,
      urlOf: (s) => this.o.urls.urlOf(s),
      hasRoute: await this.routable(trail, args.goal),
    });
    this.deadEnds.add(stateKey(current));
    for (const target of choice.targets) {
      const observation = await this.o.navigator.goTo(target, signal);
      if (!observation) {
        this.o.logger.warn("recovery target not reached", { url: target.url });
        continue;
      }
      await this.learnDeadEnd(trail, target);
      this.attempts += 1;
      const start: LoopStart = { observation, acted: true, maxSteps: remaining, ...this.carry };
      return { kind: "retry", start, target: target.url ?? "planned route", index: target.index };
    }
    return skip(
      choice.blockedBy
        ? `a step with side effects (${describe(choice.blockedBy)}) lies between every known good state and here, so it cannot be redone`
        : "no known good state to go back to",
    );
  }

  /** Avoid the step that led into the dead end and teach the graph that its edges did not work out. */
  private async learnDeadEnd(trail: readonly Transition[], target: RecoveryTarget): Promise<void> {
    const dead = trail.slice(target.index);
    const entering = dead[0];
    if (entering && "target" in entering.action) {
      this.carry.avoid.add(
        avoidKey(entering.from, entering.action.target.locator, entering.action.kind === "press"),
      );
    }
    for (const t of dead) {
      if (t !== entering && (t.sideEffect || stateKey(t.from) !== stateKey(t.to))) continue;
      await this.o.store
        .recordOutcome(transitionKey(t), { ok: false, durationMs: 0 })
        .catch((error: unknown) => {
          this.o.logger.warn("could not record failed edge", { error: String(error) });
        });
    }
  }

  /** States of the trail that have no stable URL but a planned route to a goal target. */
  private async routable(
    trail: readonly Transition[],
    goal: Goal,
  ): Promise<(s: Transition["from"]) => boolean> {
    const planner = new RoutePlanner(this.o.store.loadGraph());
    const ok = new Set<string>();
    for (const t of trail) {
      if (this.o.urls.urlOf(t.from) !== undefined || ok.has(stateKey(t.from))) continue;
      if (await planner.plan(t.from, goal)) ok.add(stateKey(t.from));
    }
    return (s) => ok.has(stateKey(s));
  }
}

const skip = (why: string): RecoveryDecision => ({ kind: "skip", why });

function describe(t: Transition): string {
  const { action } = t;
  return "target" in action ? `${action.kind} "${action.target.name}"` : action.kind;
}
