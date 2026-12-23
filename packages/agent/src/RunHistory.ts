import type { Candidate, HistoryEntry } from "@desirepath/core";
import type { ResolvedAction } from "./ActionResolver.js";
import type { Observation } from "./StateObserver.js";
import { statusSignature } from "./candidateKeys.js";

const SHOWN_STEPS = 10;
/** Consecutive steps without any visible effect before the run gives up. */
export const MAX_STALLED_STEPS = 3;

function isValueAction(kind: string): boolean {
  return kind === "fill" || kind === "select";
}

/**
 * What the current run has done so far: feeds the decision model ("steps done so far") and the
 * loop guard (a step without effect, or re-filling an already filled field, is not offered again).
 * A filled field is offered again only after the page moved on: a click or Enter came after the
 * fill AND the state differs from the one the fill ended in (a todo list that grew, a form that
 * stays filled after submit). Filling a field never re-opens another one.
 */
export class RunHistory {
  private readonly entries: HistoryEntry[] = [];
  private readonly done = new Map<string, { hash: string; moves: number }>();
  /** Clicks and Enter presses recorded so far. */
  private moves = 0;
  /** The field the last step typed into (undefined after any other step). */
  private lastFill: string | undefined;
  private stalled = 0;

  /** A new loop continues this run: it gets its own allowance of steps without effect. */
  resume(): void {
    this.stalled = 0;
  }

  /** A step that failed or was refused, so that models try another way. */
  fail(step: Parameters<typeof stepEntry>[0]): void {
    this.entries.push({ ...stepEntry(step), outcome: "failed" });
  }

  /** The browser's back button. HistoryEntry has no such kind: it reads as a click on the browser. */
  back(leftPage: string, outcome: HistoryEntry["outcome"]): void {
    const name = `Back, leaving the wrong page: ${leftPage}`;
    this.entries.push({ kind: "click", role: "browser", name, outcome });
    if (outcome === "state changed") this.moves += 1;
    this.lastFill = undefined;
  }

  /** The last steps, oldest first. */
  recent(): HistoryEntry[] {
    return this.entries.slice(-SHOWN_STEPS);
  }

  get isStalled(): boolean {
    return this.stalled >= MAX_STALLED_STEPS;
  }

  /** True when the last step typed into this field: the only one Enter is offered for. */
  justFilled(observation: Observation, candidate: Candidate): boolean {
    return this.lastFill === stepKey(observation, candidate);
  }

  /** True when this fill/select already succeeded, the field still reports a value and nothing moved on since. */
  alreadyDone(observation: Observation, candidate: Candidate): boolean {
    if (!candidate.actions.some(isValueAction)) return false;
    const set = candidate.status?.filled === true || candidate.status?.hasSelection === true;
    const entry = this.done.get(stepKey(observation, candidate));
    if (!set || !entry) return false;
    const movedOn = entry.hash !== observation.state.hash && this.moves > entry.moves;
    return !movedOn;
  }

  /** Records an executed step; returns whether it had any visible effect. */
  record(args: {
    from: Observation;
    to: Observation;
    candidate: Candidate;
    resolved: ResolvedAction;
    /** The decision model's description of a vision target. */
    label?: string;
    /** The page's text changed, although no control may show it. */
    contentChanged?: boolean;
  }): boolean {
    const { from, to, candidate, resolved } = args;
    const kind = resolved.action.kind;
    // A select may already show an option, so its first success counts although no flag flips.
    const firstSelect = kind === "select" && !this.done.has(stepKey(from, candidate));
    const progress =
      firstSelect ||
      from.state.hash !== to.state.hash ||
      statusSignature(from) !== statusSignature(to) ||
      pixelsChanged(from, to) ||
      args.contentChanged === true;
    this.lastFill = kind === "fill" ? stepKey(from, candidate) : undefined;
    if (kind !== "goto" && kind !== "back") {
      const outcome = progress ? "state changed" : "no visible change";
      this.entries.push({
        ...stepEntry({ kind, candidate, resolved, label: args.label }),
        outcome,
      });
      this.noteMove({ kind, progress, key: stepKey(from, candidate), hash: to.state.hash });
    }
    this.stalled = progress ? 0 : this.stalled + 1;
    return progress;
  }

  /** Counts clicks and Enter presses, and remembers where a successful fill/select left the page. */
  private noteMove(step: { kind: string; progress: boolean; key: string; hash: string }): void {
    if (step.kind === "click" || step.kind === "press") this.moves += 1;
    if (step.progress && isValueAction(step.kind)) {
      this.done.set(step.key, { hash: step.hash, moves: this.moves });
    }
  }
}

/**
 * Vision pages: a click can change pixels outside every detected box (selection ring, a drawn
 * shape), which region signatures cannot see. Compared only when both sides have a frame.
 */
function pixelsChanged(from: Observation, to: Observation): boolean {
  return from.frame !== undefined && to.frame !== undefined && from.frame !== to.frame;
}

/** A step as history shows it, without its outcome. */
function stepEntry(args: {
  kind: HistoryEntry["kind"];
  candidate: Pick<Candidate, "role" | "name" | "locator"> & { source?: Candidate["source"] };
  resolved?: ResolvedAction;
  label?: string;
}): Omit<HistoryEntry, "outcome"> {
  const { kind, candidate, resolved, label } = args;
  const action = resolved?.action;
  const placeholder = action && "value" in action ? action.value : undefined;
  // Vision targets are only known by position; their region signature would just confuse a model.
  const at = candidate.source === "vision" ? /^xy=(\d+),(\d+)$/.exec(candidate.locator) : null;
  return {
    kind,
    role: candidate.role,
    name: at ? "" : candidate.name,
    ...(at ? { at: `x=${at[1]},y=${at[2]}` } : {}),
    ...(at && label ? { label } : {}),
    ...(placeholder === undefined ? {} : { placeholder }),
    ...(resolved?.typed === undefined ? {} : { text: resolved.typed }),
  };
}

/** Per origin, not per state: filling a field often changes the state (a button appears). */
function stepKey(observation: Observation, candidate: Candidate): string {
  return `${observation.state.origin}|${candidate.role}|${candidate.locator}`;
}
