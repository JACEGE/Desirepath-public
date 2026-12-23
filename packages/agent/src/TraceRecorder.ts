import type { StateFingerprint, Transition } from "@desirepath/core";
import { keyedByFill } from "./keyedByFill.js";
import type { Logger } from "@desirepath/decision";
import { eraseLoops, type SqliteGraphStore } from "@desirepath/memory";

/**
 * Collects the run's transitions. Every edge is upserted immediately (a failed run still teaches
 * the graph); on success `finish` loop-erases the trace and marks the goal's terminal state and
 * the states behind `requires` edges. A failing store is logged, never fatal.
 */
export class TraceRecorder {
  private readonly trace: Transition[] = [];

  constructor(
    private readonly options: { store: SqliteGraphStore; goal: string; logger: Logger },
  ) {}

  get transitions(): readonly Transition[] {
    return this.trace;
  }

  async record(step: Transition): Promise<void> {
    const transition = keyedByFill(step, this.trace.at(-1));
    this.trace.push(transition);
    try {
      await this.options.store.upsertTransition(transition);
    } catch (error) {
      this.options.logger.warn("could not store transition", { error: String(error) });
    }
  }

  /** Returns the loop-erased route that completed the goal (empty if nothing was recorded). */
  async finish(success: boolean): Promise<Transition[]> {
    const route = eraseLoops(this.trace);
    const last = route.at(-1);
    if (!success || !last) return route;
    const required: StateFingerprint[] = route.filter((t) => t.requires).map((t) => t.to);
    try {
      await this.options.store.markGoalReached(this.options.goal, last.to, required);
    } catch (error) {
      this.options.logger.warn("could not mark goal reached", { error: String(error) });
    }
    return route;
  }
}
