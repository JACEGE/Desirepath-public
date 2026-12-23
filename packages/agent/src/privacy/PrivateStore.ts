import { type Transition, type TransitionKey, transitionKey } from "@desirepath/core";
import { type GoalRoute, NavigationGraph, type SqliteGraphStore } from "@desirepath/memory";
import type { ValueMask } from "../script/ValueMask.js";
import { maskDeep, revealTarget } from "./maskDeep.js";

/** What a run uses of the graph store. */
export type RunStore = Omit<SqliteGraphStore, "close" | "outgoing"> & {
  /** False for a step that must not be stored. */
  canHold(step: Transition): boolean;
};

/**
 * The graph store as one run sees it: real names in memory, variable names on disk. An address that
 * holds a value is not stored at all, because a page may write it in a form that cannot be restored.
 */
export class PrivateStore implements RunStore {
  /** Edges of this run whose key on disk is another one than in memory. */
  private readonly stored = new Map<TransitionKey, TransitionKey>();

  constructor(
    private readonly store: SqliteGraphStore,
    private readonly mask: ValueMask,
  ) {}

  canHold({ action }: Transition): boolean {
    return action.kind !== "goto" || !this.mask.holds(action.url);
  }

  async upsertTransition(t: Transition): Promise<void> {
    if (!this.canHold(t)) return;
    // The goal was masked before it was normalized.
    const masked = { ...maskDeep(this.mask, t), goal: t.goal };
    this.stored.set(transitionKey(t), transitionKey(masked));
    await this.store.upsertTransition(masked);
  }

  loadGraph(): NavigationGraph {
    const graph = this.store.loadGraph();
    if (this.mask.empty) return graph;
    const real = new NavigationGraph();
    const inMemory = new Map<TransitionKey, TransitionKey>();
    for (const edge of graph.allTransitions()) {
      const shown = revealTarget(this.mask, edge);
      const key = transitionKey(edge);
      this.stored.set(transitionKey(shown), key);
      inMemory.set(key, transitionKey(shown));
      real.set(shown, graph.durationsOf(key));
    }
    for (const { goal, route } of graph.allGoalRoutes()) {
      real.addGoalRoute(goal, {
        ...route,
        steps: route.steps.map((key) => inMemory.get(key) ?? key),
      });
    }
    return real;
  }

  recordOutcome(...[edge, outcome]: Parameters<SqliteGraphStore["recordOutcome"]>): Promise<void> {
    return this.store.recordOutcome(this.stored.get(edge) ?? edge, outcome);
  }

  async recordStateUrl(entry: Parameters<SqliteGraphStore["recordStateUrl"]>[0]): Promise<void> {
    if (!this.mask.holds(entry.url)) await this.store.recordStateUrl(entry);
  }

  stateUrls(): ReturnType<SqliteGraphStore["stateUrls"]> {
    return this.store.stateUrls();
  }

  recordGoalRun(...args: Parameters<SqliteGraphStore["recordGoalRun"]>): Promise<void> {
    return this.store.recordGoalRun(...args);
  }

  goalRun(goal: string): ReturnType<SqliteGraphStore["goalRun"]> {
    return this.store.goalRun(goal);
  }

  recordGoalRoute(goal: string, route: GoalRoute): Promise<void> {
    return this.store.recordGoalRoute(goal, this.onDisk(route));
  }

  forgetGoalRoute(goal: string, route: GoalRoute): Promise<void> {
    return this.store.forgetGoalRoute(goal, this.onDisk(route));
  }

  private onDisk(route: GoalRoute): GoalRoute {
    return {
      ...route,
      steps: route.steps.map((key) => this.stored.get(key) ?? key),
      evidence: route.evidence.map((words) => this.mask.text(words)),
    };
  }
}
