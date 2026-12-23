import type { Transition } from "@desirepath/core";
import { keyedByFill } from "./keyedByFill.js";
import type { Logger } from "@desirepath/decision";
import type { RunStore } from "./privacy/PrivateStore.js";

/**
 * Collects the run's transitions. Every edge is upserted immediately (a failed run still teaches
 * the graph). A failing store is logged, never fatal.
 */
export class TraceRecorder {
  private readonly trace: Transition[] = [];

  constructor(
    private readonly options: {
      store: RunStore;
      logger: Logger;
      /** Shared by all recorders of a run: it did something the graph has no edge for. */
      gap?: { open: boolean };
    },
  ) {}

  get transitions(): readonly Transition[] {
    return this.trace;
  }

  async record(step: Transition): Promise<void> {
    if (!this.options.store.canHold(step)) return this.skip(step);
    const transition = keyedByFill(step, this.trace.at(-1));
    this.trace.push(transition);
    try {
      await this.options.store.upsertTransition(transition);
    } catch (error) {
      this.options.logger.warn("could not store transition", { error: String(error) });
    }
  }

  /**
   * A step no replay could repeat. It stays out of the graph, and the run's route is not
   * stored: a replay would leave the step out and still claim success.
   */
  skip(step: Transition): void {
    this.trace.push(step);
    if (this.options.gap) this.options.gap.open = true;
  }
}
