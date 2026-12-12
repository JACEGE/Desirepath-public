import type { Candidate } from "@desirepath/core";
import type { DenialLog } from "./DenialLog.js";
import { RunHistory } from "./RunHistory.js";
import type { Observation } from "./StateObserver.js";
import { avoidKey, blockKey } from "./candidateKeys.js";

/**
 * The loop's memory of what not to offer again: candidates that had no effect or failed (blocked,
 * shared with recovery), candidates recovery forbids (avoid), fields already filled (history) and
 * controls whose irreversible click was denied in this run (by meaning, not by position).
 */
export class LoopGuard {
  readonly history = new RunHistory();

  constructor(
    private readonly blocked: Set<string> = new Set(),
    private readonly avoid: ReadonlySet<string> = new Set(),
    private readonly denials?: DenialLog,
  ) {}

  /** The candidates still worth offering to the decision model. */
  open(observation: Observation): Candidate[] {
    return observation.candidates.filter(
      (c) =>
        !this.blocked.has(blockKey(observation, c)) &&
        !this.avoid.has(avoidKey(observation.state, c.locator)) &&
        !this.history.alreadyDone(observation, c) &&
        !this.denials?.isDenied(c),
    );
  }

  block(observation: Observation, candidate: Candidate): void {
    this.blocked.add(blockKey(observation, candidate));
  }
}
