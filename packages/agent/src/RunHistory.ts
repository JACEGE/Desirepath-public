import type { Candidate, HistoryEntry } from "@desirepath/core";
import type { ResolvedAction } from "./ActionResolver.js";
import type { Observation } from "./StateObserver.js";

const SHOWN_STEPS = 10;
/** Consecutive steps without any visible effect before the run gives up. */
export const MAX_STALLED_STEPS = 3;

/**
 * Stable summary of everything that can change without the fingerprint changing (field states).
 * Also the "form contents" part of a block key: a click that did nothing is only known to do
 * nothing GIVEN these states (an empty-form submit says nothing about the filled form).
 */
export function statusSignature(observation: Observation): string {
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
    /** The decision model's description of a vision target. */
    label?: string;
  }): boolean {
    const { from, to, candidate, resolved } = args;
    const kind = resolved.action.kind;
    // A select may already show an option, so its first success counts although no flag flips.
    const firstSelect = kind === "select" && !this.done.has(stepKey(from, candidate));
    const progress =
      firstSelect ||
      from.state.hash !== to.state.hash ||
      statusSignature(from) !== statusSignature(to) ||
      pixelsChanged(from, to);
    if (kind === "click" || kind === "fill" || kind === "select") {
      this.entries.push(toEntry({ kind, candidate, resolved, progress, label: args.label }));
      if (progress && isValueAction(kind)) this.done.add(stepKey(from, candidate));
    }
    this.stalled = progress ? 0 : this.stalled + 1;
    return progress;
  }
}

/**
 * Vision pages: a click can change pixels outside every detected box (selection ring, a drawn
 * shape), which region signatures cannot see. Compared only when both sides have a frame.
 */
function pixelsChanged(from: Observation, to: Observation): boolean {
  return from.frame !== undefined && to.frame !== undefined && from.frame !== to.frame;
}

function toEntry(args: {
  kind: HistoryEntry["kind"];
  candidate: Candidate;
  resolved: ResolvedAction;
  progress: boolean;
  label?: string;
}): HistoryEntry {
  const { kind, candidate, resolved, progress, label } = args;
  const placeholder = "value" in resolved.action ? resolved.action.value : undefined;
  // Vision targets are only known by position; their region signature would just confuse a model.
  const at = candidate.source === "vision" ? /^xy=(\d+),(\d+)$/.exec(candidate.locator) : null;
  return {
    kind,
    role: candidate.role,
    name: at ? "" : candidate.name,
    ...(at ? { at: `x=${at[1]},y=${at[2]}` } : {}),
    ...(at && label ? { label } : {}),
    ...(placeholder === undefined ? {} : { placeholder }),
    outcome: progress ? "state changed" : "no visible change",
  };
}

/** Per origin, not per state: filling a field often changes the state (a button appears). */
function stepKey(observation: Observation, candidate: Candidate): string {
  return `${observation.state.origin}|${candidate.role}|${candidate.locator}`;
}
