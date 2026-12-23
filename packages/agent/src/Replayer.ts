import {
  type Goal,
  type Route,
  type Transition,
  sameState,
  type TransitionKey,
  transitionKey,
} from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import { goalSelfLoops, type NavigationGraph, type RoutePlanner } from "@desirepath/memory";
import { type EdgeRun, EdgeRunner } from "./EdgeRunner.js";
import { isVisualEdge } from "./replayTarget.js";
import type { Observation, StateObserver } from "./StateObserver.js";
import type { RunStore } from "./privacy/PrivateStore.js";

export type ReplayOutcome = {
  /** success: a goal target state was reached; handoff: continue with the cascade; denied: stop. */
  status: "success" | "handoff" | "denied";
  observation: Observation;
  steps: number;
  /** Replayed edges, decidedBy "graph". */
  transitions: Transition[];
  reason: string;
  replans: number;
};

export type ReplayerOptions = {
  graph: NavigationGraph;
  planner: Pick<RoutePlanner, "plan">;
  store: Pick<RunStore, "recordOutcome" | "upsertTransition">;
  observer: Pick<StateObserver, "observe" | "enrich">;
  runner: EdgeRunner;
  maxReplans: number;
  logger: Logger;
};

type Progress = {
  done: Transition[];
  failed: Set<string>;
  steps: number;
};

type RunState = { observation: Observation; progress: Progress; replans: number };

function outcomeOf(run: RunState, status: ReplayOutcome["status"], reason: string): ReplayOutcome {
  return {
    status,
    observation: run.observation,
    steps: run.progress.steps,
    transitions: run.progress.done,
    reason,
    replans: run.replans,
  };
}

/** Steps already replayed on the page as it is now (a goto/back reloads it, so they run again). */
function ranOnPage(done: readonly Transition[]): Set<TransitionKey> {
  const left = done.findLastIndex((t) => t.action.kind === "goto" || t.action.kind === "back");
  return new Set(done.slice(left + 1).map(transitionKey));
}

type Followed = {
  kind: "arrived" | "deviated" | "handoff" | "denied";
  observation: Observation;
  why?: string;
};

/**
 * Rung 1: replays the cheapest known route like a navigation app. Every step is verified against
 * the edge's resulting state; on deviation the route is re-planned from where the page actually is
 * (bounded), and when no route remains control goes back to the cascade. Never asks a model.
 */
export class Replayer {
  constructor(private readonly o: ReplayerOptions) {}

  async run(goal: Goal, signal: AbortSignal, start?: Observation): Promise<ReplayOutcome> {
    const run: RunState = {
      observation: start ?? (await this.o.observer.observe(signal)),
      progress: { done: [], failed: new Set(), steps: 0 },
      replans: 0,
    };
    for (;;) {
      const outcome = await this.round(goal, run, signal);
      if (outcome) return outcome;
    }
  }

  /** One plan + follow cycle; returns the final outcome, or undefined to plan again. */
  private async round(
    goal: Goal,
    run: RunState,
    signal: AbortSignal,
  ): Promise<ReplayOutcome | undefined> {
    if (run.progress.steps > 0 && this.atGoal(goal, run)) {
      return outcomeOf(run, "success", "goal reached (replay)");
    }
    const route = await this.o.planner.plan(run.observation.state, goal);
    const stop = this.cannotFollow(route, run);
    if (stop !== undefined || !route) return outcomeOf(run, "handoff", stop ?? "no known route");
    const followed = await this.follow({ route, ...run }, signal);
    run.observation = followed.observation;
    return this.afterFollow(goal, run, followed);
  }

  private cannotFollow(route: Route | null, run: RunState): string | undefined {
    if (!route?.steps[0]) return "no known route";
    // Any step that already failed this run would fail again (and the fills before it would repeat).
    if (route.steps.some((step) => run.progress.failed.has(transitionKey(step)))) {
      return "route step failed";
    }
    return run.replans > this.o.maxReplans ? "too many re-plans" : undefined;
  }

  private afterFollow(goal: Goal, run: RunState, followed: Followed): ReplayOutcome | undefined {
    if (followed.kind === "handoff") {
      return outcomeOf(run, "handoff", followed.why ?? "cannot replay");
    }
    if (followed.kind === "denied") return outcomeOf(run, "denied", "irreversible action denied");
    const stuck = followed.kind === "arrived" && !this.atGoal(goal, run);
    run.replans += followed.kind === "deviated" || stuck ? 1 : 0;
    return undefined;
  }

  /** In a target state AND everything the goal does inside that state has run. */
  private atGoal(goal: Goal, run: RunState): boolean {
    const { state } = run.observation;
    if (!this.o.graph.goalTargets(goal).some((t) => sameState(t.state, state))) return false;
    const ran = ranOnPage(run.progress.done);
    return goalSelfLoops(state, goal, this.o.graph).every((t) => ran.has(transitionKey(t)));
  }

  private async follow(
    args: { route: Route; observation: Observation; progress: Progress },
    signal: AbortSignal,
  ): Promise<Followed> {
    let { observation } = args;
    for (const edge of args.route.steps) {
      // A re-planned route attaches the state's self-loops again: an add-to-cart must not repeat.
      const loop = sameState(edge.from, edge.to);
      if (loop && ranOnPage(args.progress.done).has(transitionKey(edge))) continue;
      // A visual edge needs the detector's boxes; pure DOM edges never do.
      if (isVisualEdge(edge)) observation = await this.o.observer.enrich(observation, signal);
      const run = await this.o.runner.run({ edge, observation }, signal);
      if (run.kind === "unresolvable") {
        return { kind: "handoff", observation, why: run.why };
      }
      if (run.kind === "denied") return { kind: "denied", observation };
      if (run.kind !== "done") {
        await this.fail(edge, args.progress, run);
        return { kind: "deviated", observation: await this.o.observer.observe(signal) };
      }
      args.progress.steps += 1;
      observation = await this.o.observer.observe(signal);
      if (!sameState(observation.state, edge.to)) {
        await this.fail(edge, args.progress, run);
        await this.learn(edge, { observation, run, progress: args.progress });
        return { kind: "deviated", observation };
      }
      await this.record(edge, { ok: true, durationMs: run.durationMs });
      args.progress.done.push({ ...edge, decidedBy: "graph" });
    }
    return { kind: "arrived", observation };
  }

  private async fail(edge: Transition, progress: Progress, run: EdgeRun): Promise<void> {
    this.o.logger.warn("replay deviated", { edge: edge.action.kind, result: run.kind });
    progress.failed.add(transitionKey(edge));
    await this.record(edge, { ok: false, durationMs: 0 });
  }

  /** The step did run, it just led somewhere new: teach the graph that edge. */
  private async learn(
    edge: Transition,
    seen: { observation: Observation; run: EdgeRun; progress: Progress },
  ): Promise<void> {
    const observed: Transition = {
      ...edge,
      to: seen.observation.state,
      cost: {
        medianDurationMs: seen.run.kind === "done" ? seen.run.durationMs : 0,
        successRate: 1,
      },
      stats: { hits: 1, failures: 0, lastSeen: new Date().toISOString() },
      decidedBy: "graph",
    };
    this.o.graph.upsert(observed);
    seen.progress.done.push(observed);
    await this.o.store.upsertTransition(observed).catch((error: unknown) => {
      this.o.logger.warn("could not store observed edge", { error: String(error) });
    });
  }

  private async record(edge: Transition, outcome: { ok: boolean; durationMs: number }) {
    const key = transitionKey(edge);
    this.o.graph.recordOutcome(key, outcome);
    await this.o.store.recordOutcome(key, outcome).catch((error: unknown) => {
      this.o.logger.warn("could not record replay outcome", { error: String(error) });
    });
  }
}
