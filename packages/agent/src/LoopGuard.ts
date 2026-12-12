import type { Candidate } from "@desirepath/core";
import { RunHistory } from "./RunHistory.js";
import type { Observation } from "./StateObserver.js";
import { avoidKey, blockKey } from "./candidateKeys.js";

/**
 * The loop's memory of what not to offer again: candidates that had no effect or failed (blocked,
 * shared with recovery), candidates recovery forbids (avoid) and fields already filled (history).
 */
export class LoopGuard {
  readonly history = new RunHistory();

  constructor(
    private readonly blocked: Set<string> = new Set(),
    private readonly avoid: ReadonlySet<string> = new Set(),
  ) {}

  /** The candidates still worth offering to the decision model. */
  open(observation: Observation): Candidate[] {
    return observation.candidates.filter(
      (c) =>
        !this.blocked.has(blockKey(observation, c)) &&
        !this.avoid.has(avoidKey(observation.state, c.locator)) &&
        !this.history.alreadyDone(observation, c),
    );
  }

  block(observation: Observation, candidate: Candidate): void {
    this.blocked.add(blockKey(observation, candidate));
  }
}
