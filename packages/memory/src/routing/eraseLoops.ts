import { type Transition } from "@desirepath/core";
import { stateKey } from "../graph/stateKey.js";

/** The slice of a Transition loop erasure needs. */
export type TraceStep = Pick<Transition, "from" | "to" | "sideEffect"> & Partial<Transition>;

/**
 * Loop-erases a recorded trace in O(n). When a step returns to a state already
 * on the current path, the steps since that earlier visit (the loop, including
 * this step, back actions included) are dropped, unless any of them has a
 * side effect, in which case the whole loop is kept (the detour did something,
 * e.g. add-to-cart). The trace must be connected (step i.to == step i+1.from).
 *
 * Invariants: the result is a connected path with the same start and end;
 * side-effect steps are never dropped; a state repeats only across a loop that
 * contains a side effect.
 */
export function eraseLoops<T extends TraceStep>(trace: readonly T[]): T[] {
  const first = trace[0];
  if (!first) return [];
  const walk = new LoopErasingWalk<T>(stateKey(first.from));
  for (const step of trace) walk.add(step);
  return walk.path;
}

/** Incrementally built loop-free path; see eraseLoops for the semantics. */
class LoopErasingWalk<T extends TraceStep> {
  readonly path: T[] = [];
  /** sideCount[i] = number of side-effect steps among path[0..i). */
  private readonly sideCount: number[] = [0];
  /** Positions (index into the state sequence; 0 = start) per state key, in path order. */
  private readonly positions = new Map<string, number[]>();

  constructor(startKey: string) {
    this.positions.set(startKey, [0]);
  }

  add(step: T): void {
    const key = stateKey(step.to);
    const earlier = this.positions.get(key)?.at(-1);
    if (earlier !== undefined && !this.loopHasSideEffect(earlier, step)) {
      this.truncate(earlier);
      return;
    }
    this.append(step, key);
  }

  private loopHasSideEffect(earlier: number, step: T): boolean {
    const inLoop = (this.sideCount[this.path.length] ?? 0) - (this.sideCount[earlier] ?? 0);
    return inLoop + (step.sideEffect ? 1 : 0) > 0;
  }

  /** Drops path[earlier..]; the states after `earlier` leave the path. */
  private truncate(earlier: number): void {
    for (let i = this.path.length - 1; i >= earlier; i--) {
      const dropped = this.path[i];
      if (dropped) this.forget(stateKey(dropped.to), i + 1);
    }
    this.path.length = earlier;
    this.sideCount.length = earlier + 1;
  }

  private append(step: T, key: string): void {
    this.path.push(step);
    this.sideCount.push((this.sideCount[this.path.length - 1] ?? 0) + (step.sideEffect ? 1 : 0));
    const list = this.positions.get(key) ?? [];
    list.push(this.path.length);
    this.positions.set(key, list);
  }

  private forget(key: string, position: number): void {
    const list = this.positions.get(key);
    if (list?.at(-1) === position) list.pop();
  }
}

/** True when each step starts where the previous one ended. */
export function isConnected(trace: readonly Pick<Transition, "from" | "to">[]): boolean {
  return trace.every(
    (s, i) => i === 0 || stateKey(trace[i - 1]?.to ?? s.from) === stateKey(s.from),
  );
}
