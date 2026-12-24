import { type Transition, sameState } from "@desirepath/core";
import { keyedByFill } from "./keyedByFill.js";
import type { Logger } from "@desirepath/decision";
import { onPath } from "./knownPlace.js";
import type { RunStore } from "./privacy/PrivateStore.js";

/**
 * Collects the run's transitions. Every edge is upserted immediately (a failed run still teaches
 * the graph). A failing store is logged, never fatal.
 */
export class TraceRecorder {
  private readonly trace: Transition[] = [];
  private lastPath: string | undefined;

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

  async record(step: Transition, pathHash?: string): Promise<void> {
    if (step.action.kind === "wait") await this.keepCause();
    this.lastPath = pathHash;
    if (!this.options.store.canHold(step)) return this.skip(step);
    const transition = keyedByFill(onPath(step, pathHash), this.trace.at(-1));
    this.trace.push(transition);
    await this.store(transition);
  }

  /**
   * What a wait brought was the work of the step before it. One that seemed to do nothing would be left
   * out of the route like any idle loop.
   */
  private async keepCause(): Promise<void> {
    const cause = this.trace.at(-1);
    if (!cause || cause.sideEffect || !sameState(cause.from, cause.to)) return;
    const kept = onPath({ ...cause, sideEffect: true }, this.lastPath);
    this.trace[this.trace.length - 1] = kept;
    await this.store({ ...kept, stats: { ...kept.stats, hits: 0 } });
  }

  private async store(transition: Transition): Promise<void> {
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
