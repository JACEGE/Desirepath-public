import { type Goal, type Transition, transitionKey } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import type { GoalRoute, NavigationGraph, PlannedRoute, RoutePlanner } from "@desirepath/memory";
import { arrive } from "./arrival.js";
import type { EdgeRun, EdgeRunner } from "./EdgeRunner.js";
import { isVisualEdge } from "./replayTarget.js";
import type { Observation, StateObserver } from "./StateObserver.js";
import type { RunStore } from "./privacy/PrivateStore.js";

export type ReplayOutcome = {
  /** success: a known route was completed and proved; handoff: continue with the model; denied: stop. */
  status: "success" | "handoff" | "denied";
  observation: Observation;
  steps: number;
  /** Replayed edges, decidedBy "graph". */
  transitions: Transition[];
  reason: string;
  replans: number;
  /** Routes that were tried and did not lead to the goal. */
  outdated: GoalRoute[];
};

export type ReplayerOptions = {
  graph: NavigationGraph;
  planner: Pick<RoutePlanner, "plan" | "rejoin">;
  store: Pick<RunStore, "recordOutcome" | "upsertTransition">;
  observer: Pick<StateObserver, "observe" | "enrich">;
  runner: EdgeRunner;
  /** Whether the final page shows what proved the goal when the route was learned. */
  proves: (observation: Observation, evidence: readonly string[]) => Promise<boolean>;
  maxReplans: number;
  logger: Logger;
};

type RunState = {
  observation: Observation;
  done: Transition[];
  failed: Set<string>;
  steps: number;
  replans: number;
  tried: Set<GoalRoute>;
  /** A step that belongs to the goal ran: from here on nothing may be skipped or repeated. */
  bound: boolean;
};

type Followed =
  | { kind: "arrived" }
  /** `left`: the recorded steps still to do, when the route already changed something. */
  | { kind: "deviated"; left?: Transition[] }
  | { kind: "handoff" | "denied"; why: string };

/** The steps still to do, and how many of the first ones may be replaced by another way. */
type Way = Pick<PlannedRoute, "steps" | "free" | "goalRoute">;

/**
 * Rung 1: replays the cheapest known route like a navigation app. Every step is verified on the
 * page. On deviation the way is planned again from where the page is, but a step that belongs to
 * the goal is neither skipped nor repeated; when no way remains, control goes to the model with
 * everything done so far. Never asks a model.
 */
export class Replayer {
  constructor(private readonly o: ReplayerOptions) {}

  async run(goal: Goal, signal: AbortSignal): Promise<ReplayOutcome> {
    const run: RunState = {
      observation: await this.o.observer.observe(signal),
      done: [],
      failed: new Set(),
      steps: 0,
      replans: 0,
      tried: new Set(),
      bound: false,
    };
    let way: Way | null = await this.o.planner.plan(run.observation.state, goal);
    for (;;) {
      const stop = this.cannotFollow(way, run);
      if (stop !== undefined || !way) return outcomeOf(run, "handoff", stop ?? "no known route");
      const { goalRoute } = way;
      run.tried.add(goalRoute);
      const followed = await this.follow(way, run, signal);
      if (followed.kind === "arrived") return this.conclude(run, goalRoute);
      if (followed.kind !== "deviated") return outcomeOf(run, followed.kind, followed.why);
      run.replans += 1;
      way = await this.replan(goal, run, { goalRoute, left: followed.left });
    }
  }

  private async replan(
    goal: Goal,
    run: RunState,
    { goalRoute, left }: { goalRoute: GoalRoute; left?: Transition[] },
  ): Promise<Way | null> {
    const { state } = run.observation;
    if (!left) return this.o.planner.plan(state, goal);
    const steps = this.o.planner.rejoin(state, left);
    return steps && { steps, free: 0, goalRoute };
  }

  private cannotFollow(way: Way | null, run: RunState): string | undefined {
    if (!way?.steps[0]) return "no known route from here";
    // Any step that already failed this run would fail again (and the fills before it would repeat).
    if (way.steps.some((step) => run.failed.has(transitionKey(step)))) return "route step failed";
    return run.replans > this.o.maxReplans ? "too many re-plans" : undefined;
  }

  private async conclude(run: RunState, route: GoalRoute): Promise<ReplayOutcome> {
    return (await this.o.proves(run.observation, route.evidence))
      ? outcomeOf(run, "success", "goal reached (replay)")
      : outcomeOf(run, "handoff", "the known route no longer shows the goal is reached");
  }

  private async follow(way: Way, run: RunState, signal: AbortSignal): Promise<Followed> {
    for (const [i, edge] of way.steps.entries()) {
      // A visual edge needs the detector's boxes; pure DOM edges never do.
      if (isVisualEdge(edge)) {
        run.observation = await this.o.observer.enrich(run.observation, signal);
      }
      const { observation: before } = run;
      const result = await this.o.runner.run({ edge, observation: before }, signal);
      if (result.kind === "unresolvable") return { kind: "handoff", why: result.why };
      if (result.kind === "denied") return { kind: "denied", why: "irreversible action denied" };
      if (result.kind !== "done") {
        await this.fail(edge, run, result);
        run.observation = await this.o.observer.observe(signal);
        return { kind: "deviated", ...(run.bound ? { left: way.steps.slice(i) } : {}) };
      }
      run.steps += 1;
      run.bound ||= i >= way.free;
      const next = way.steps[i + 1];
      const state = next ? edge.to : way.goalRoute.state;
      const { observation, ok } = await arrive(
        { observer: this.o.observer, actor: this.o.runner },
        { before, edge, state, next },
        signal,
      );
      run.observation = observation;
      if (!ok) {
        await this.fail(edge, run, result);
        await this.learn(edge, run, result.durationMs);
        return { kind: "deviated", ...(run.bound ? { left: way.steps.slice(i + 1) } : {}) };
      }
      await this.record(edge, { ok: true, durationMs: result.durationMs });
      run.done.push({ ...edge, decidedBy: "graph" });
    }
    return { kind: "arrived" };
  }

  private async fail(edge: Transition, run: RunState, result: EdgeRun): Promise<void> {
    this.o.logger.warn("replay deviated", { edge: edge.action.kind, result: result.kind });
    run.failed.add(transitionKey(edge));
    await this.record(edge, { ok: false, durationMs: 0 });
  }

  /** The step did run, it just led somewhere new: teach the graph that edge. */
  private async learn(edge: Transition, run: RunState, durationMs: number): Promise<void> {
    const observed: Transition = {
      ...edge,
      to: run.observation.state,
      cost: { medianDurationMs: durationMs, successRate: 1 },
      stats: { hits: 1, failures: 0, lastSeen: new Date().toISOString() },
      decidedBy: "graph",
    };
    this.o.graph.upsert(observed);
    run.done.push(observed);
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

function outcomeOf(run: RunState, status: ReplayOutcome["status"], reason: string): ReplayOutcome {
  return {
    status,
    observation: run.observation,
    steps: run.steps,
    transitions: run.done,
    reason,
    replans: run.replans,
    outdated: status === "handoff" ? [...run.tried] : [],
  };
}
