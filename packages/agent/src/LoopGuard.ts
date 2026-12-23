import type { Candidate } from "@desirepath/core";
import type { DenialLog } from "./DenialLog.js";
import { RunHistory } from "./RunHistory.js";
import type { Observation } from "./StateObserver.js";
import { avoidKey, blockKey } from "./candidateKeys.js";
import { pressOffer } from "./pressCandidates.js";

/**
 * The loop's memory of what not to offer again: candidates that had no effect or failed (blocked,
 * shared with recovery), candidates recovery forbids (avoid), fields already filled (history) and
 * controls whose irreversible click was denied in this run (by meaning, not by position).
 */
export class LoopGuard {
  constructor(
    private readonly blocked: Set<string> = new Set(),
    private readonly avoid: ReadonlySet<string> = new Set(),
    private readonly denials?: DenialLog,
    readonly history: RunHistory = new RunHistory(),
  ) {}

  /**
   * The candidates still worth offering to the decision model: the perceived ones, and right after
   * typing into a text field a "press Enter" step for it (see pressOffer).
   */
  open(observation: Observation): Candidate[] {
    return observation.candidates
      .flatMap((c) => [c, this.history.justFilled(observation, c) ? pressOffer(c) : undefined])
      .filter((c): c is Candidate => c !== undefined && this.isOpen(observation, c));
  }

  private isOpen(observation: Observation, c: Candidate): boolean {
    return (
      !this.isBlocked(observation, c) &&
      !this.avoid.has(avoidKey(observation.state, c.locator, c.actions.includes("press"))) &&
      !this.history.alreadyDone(observation, c) &&
      !this.denials?.isDenied(c)
    );
  }

  /** True when this step already failed or had no effect on exactly this page. */
  isBlocked(observation: Observation, candidate: Candidate): boolean {
    return this.blocked.has(blockKey(observation, candidate));
  }

  block(observation: Observation, candidate: Candidate): void {
    this.blocked.add(blockKey(observation, candidate));
  }
}
