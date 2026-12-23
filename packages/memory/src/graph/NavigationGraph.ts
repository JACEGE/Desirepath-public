import {
  type StateFingerprint,
  normalizeGoalText,
  type Transition,
  type TransitionKey,
  transitionKey,
} from "@desirepath/core";
import { initialDurations, mergeObserved } from "./mergeTransition.js";
import { type Outcome, applyOutcome } from "./outcome.js";
import { stateKey } from "./stateKey.js";

/** How a goal was completed once: the recorded steps, and what proved it at the end. */
export type GoalRoute = {
  /** The state it ended in. */
  state: StateFingerprint;
  /** Edges of the loop-erased run, in order. */
  steps: TransitionKey[];
  /**
   * How many of the first steps only navigated: any way to where they lead will do. From the first
   * step that changed something on, every step belongs to the goal.
   */
  free: number;
  /** Words of the final page that proved the goal; a replay has to end on a page that shows them. */
  evidence: string[];
};

/** In-memory adjacency structure; the planner's view of the store. */
export class NavigationGraph {
  private readonly edges = new Map<TransitionKey, Transition>();
  private readonly out = new Map<string, TransitionKey[]>();
  private readonly states = new Map<string, StateFingerprint>();
  private readonly durations = new Map<TransitionKey, number[]>();
  private readonly goals = new Map<string, GoalRoute[]>();

  /** Adds the edge, or merges stats into the existing edge with the same key. */
  upsert(t: Transition): Transition {
    const key = transitionKey(t);
    const existing = this.edges.get(key);
    if (!existing) return this.set(t, initialDurations(t));
    const merged = mergeObserved(
      { transition: existing, durations: this.durations.get(key) ?? [] },
      t,
    );
    this.edges.set(key, merged.transition);
    this.durations.set(key, merged.durations);
    return merged.transition;
  }

  /** Replaces/inserts an edge verbatim (used when loading from storage). */
  set(t: Transition, durations: readonly number[]): Transition {
    const key = transitionKey(t);
    if (!this.edges.has(key)) {
      const fromKey = stateKey(t.from);
      this.out.set(fromKey, [...(this.out.get(fromKey) ?? []), key]);
    }
    this.edges.set(key, t);
    this.durations.set(key, [...durations]);
    this.states.set(stateKey(t.from), t.from);
    this.states.set(stateKey(t.to), t.to);
    return t;
  }

  get(key: TransitionKey): Transition | undefined {
    return this.edges.get(key);
  }

  durationsOf(key: TransitionKey): readonly number[] {
    return this.durations.get(key) ?? [];
  }

  outgoing(from: StateFingerprint): Transition[] {
    const keys = this.out.get(stateKey(from)) ?? [];
    return keys.flatMap((k) => {
      const t = this.edges.get(k);
      return t ? [t] : [];
    });
  }

  /** Every state seen as a source or target of an edge. */
  allStates(): StateFingerprint[] {
    return [...this.states.values()];
  }

  allTransitions(): Transition[] {
    return [...this.edges.values()];
  }

  hasState(s: StateFingerprint): boolean {
    return this.states.has(stateKey(s));
  }

  /** Mirrors GraphStore.recordOutcome on the in-memory copy. Unknown edges are ignored. */
  recordOutcome(key: TransitionKey, outcome: Outcome): Transition | undefined {
    const t = this.edges.get(key);
    if (!t) return undefined;
    const r = applyOutcome(t, this.durations.get(key) ?? [], outcome);
    this.edges.set(key, r.transition);
    this.durations.set(key, r.durations);
    return r.transition;
  }

  addGoalRoute(goal: string, route: GoalRoute): void {
    const key = normalizeGoalText(goal);
    this.goals.set(key, [...(this.goals.get(key) ?? []), route]);
    this.states.set(stateKey(route.state), route.state);
  }

  goalRoutes(goal: string): readonly GoalRoute[] {
    return this.goals.get(normalizeGoalText(goal)) ?? [];
  }

  allGoalRoutes(): { goal: string; route: GoalRoute }[] {
    return [...this.goals].flatMap(([goal, routes]) => routes.map((route) => ({ goal, route })));
  }
}
