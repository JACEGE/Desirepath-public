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

/** A state in which a goal was completed, plus preconditions seen on the way. */
export type GoalTarget = {
  state: StateFingerprint;
  /** States that routes to this target must pass through (targets of `requires` edges). */
  requiredStates: StateFingerprint[];
};

/** In-memory adjacency structure; the planner's view of the store. */
export class NavigationGraph {
  private readonly edges = new Map<TransitionKey, Transition>();
  private readonly out = new Map<string, TransitionKey[]>();
  private readonly states = new Map<string, StateFingerprint>();
  private readonly durations = new Map<TransitionKey, number[]>();
  private readonly goals = new Map<string, Map<string, GoalTarget>>();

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

  /**
   * Records `terminal` as a state in which `goal` was completed. Repeated calls
   * for the same terminal union the required states (never forget a precondition).
   */
  markGoalReached(
    goal: string,
    terminal: StateFingerprint,
    requiredStates: readonly StateFingerprint[] = [],
  ): void {
    const goalKey = normalizeGoalText(goal);
    const targets = this.goals.get(goalKey) ?? new Map<string, GoalTarget>();
    const tKey = stateKey(terminal);
    const merged = new Map<string, StateFingerprint>();
    for (const s of [...(targets.get(tKey)?.requiredStates ?? []), ...requiredStates]) {
      merged.set(stateKey(s), s);
    }
    targets.set(tKey, { state: terminal, requiredStates: [...merged.values()] });
    this.goals.set(goalKey, targets);
    this.states.set(tKey, terminal);
  }

  /** Convenience: terminal = last step's `to`, requirements = `to` of every `requires` step. */
  markGoalRun(goal: string, trace: readonly Transition[]): void {
    const last = trace.at(-1);
    if (!last) return;
    this.markGoalReached(
      goal,
      last.to,
      trace.filter((t) => t.requires).map((t) => t.to),
    );
  }

  goalTargets(goal: string): GoalTarget[] {
    return [...(this.goals.get(normalizeGoalText(goal))?.values() ?? [])];
  }

  allGoalTargets(): { goal: string; target: GoalTarget }[] {
    return [...this.goals].flatMap(([goal, m]) =>
      [...m.values()].map((target) => ({ goal, target })),
    );
  }
}
