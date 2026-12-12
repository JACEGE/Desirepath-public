import type { Candidate, HistoryEntry } from "@desirepath/core";
import type { ResolvedAction } from "./ActionResolver.js";
import type { Observation } from "./StateObserver.js";

const SHOWN_STEPS = 10;
/** Consecutive steps without any visible effect before the run gives up. */
export const MAX_STALLED_STEPS = 3;

/** Stable summary of everything that can change without the fingerprint changing (field states). */
function statusSignature(observation: Observation): string {
  return observation.candidates
    .map((c) => `${c.role}|${c.name}|${JSON.stringify(c.status ?? {})}`)
    .sort()
    .join("\n");
}

function isValueAction(kind: string): boolean {
  return kind === "fill" || kind === "select";
}

/**
 * What the current run has done so far: feeds the decision model ("steps done so far") and the
 * loop guard (a step without effect, or re-filling an already filled field, is not offered again).
 */
export class RunHistory {
  private readonly entries: HistoryEntry[] = [];
  private readonly done = new Set<string>();
  private stalled = 0;

  /** The last steps, oldest first. */
  recent(): HistoryEntry[] {
    return this.entries.slice(-SHOWN_STEPS);
  }

  get isStalled(): boolean {
    return this.stalled >= MAX_STALLED_STEPS;
  }

  /** True when this fill/select already succeeded and the field still reports a value. */
  alreadyDone(observation: Observation, candidate: Candidate): boolean {
    const set = candidate.status?.filled === true || candidate.status?.hasSelection === true;
    return set && this.done.has(stepKey(observation, candidate));
  }

  /** Records an executed step; returns whether it had any visible effect. */
  record(args: {
    from: Observation;
    to: Observation;
    candidate: Candidate;
    resolved: ResolvedAction;
  }): boolean {
    const { from, to, candidate, resolved } = args;
    const kind = resolved.action.kind;
    // A select may already show an option, so its first success counts although no flag flips.
    const firstSelect = kind === "select" && !this.done.has(stepKey(from, candidate));
    const progress =
      firstSelect ||
      from.state.hash !== to.state.hash ||
      statusSignature(from) !== statusSignature(to);
    if (kind === "click" || kind === "fill" || kind === "select") {
      this.entries.push(toEntry(kind, candidate, resolved, progress));
      if (progress && isValueAction(kind)) this.done.add(stepKey(from, candidate));
    }
    this.stalled = progress ? 0 : this.stalled + 1;
    return progress;
  }
}

function toEntry(
  kind: HistoryEntry["kind"],
  candidate: Candidate,
  resolved: ResolvedAction,
  progress: boolean,
): HistoryEntry {
  const placeholder = "value" in resolved.action ? resolved.action.value : undefined;
  return {
    kind,
    role: candidate.role,
    name: candidate.name,
    ...(placeholder === undefined ? {} : { placeholder }),
    outcome: progress ? "state changed" : "no visible change",
  };
}

/** Per origin, not per state: filling a field often changes the state (a button appears). */
function stepKey(observation: Observation, candidate: Candidate): string {
  return `${observation.state.origin}|${candidate.role}|${candidate.locator}`;
}
