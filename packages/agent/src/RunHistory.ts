import {
  type ActionTarget,
  type Candidate,
  type HistoryEntry,
  type Transition,
  sameState,
} from "@desirepath/core";
import type { ResolvedAction } from "./ActionResolver.js";
import type { Observation } from "./StateObserver.js";
import { statusSignature } from "./candidateKeys.js";
import { pixelsChanged } from "./pageChange.js";
import { stateAfter } from "./stateAfter.js";

/** The planner proves its claims with these, so a long run needs more than the last few. */
const SHOWN_STEPS = 20;
/** Consecutive steps without any visible effect before the run gives up. */
export const MAX_STALLED_STEPS = 3;

const STILL_AT_WORK = "the page is still at work on it";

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
  /** Addresses the run left with the back button. */
  private readonly left = new Set<string>();

  /** The history of steps a replay already did on the page that is open now. */
  static ofReplay(steps: readonly Transition[]): RunHistory {
    const history = new RunHistory();
    history.entries.push(...steps.map(replayedEntry));
    return history;
  }

  /** A new loop continues this run: it gets its own allowance of steps without effect. */
  resume(): void {
    this.stalled = 0;
  }

  /** A step that failed or was refused, so that models try another way. */
  fail(step: Parameters<typeof stepEntry>[0], why?: string): void {
    this.entries.push({
      ...stepEntry(step),
      outcome: "failed",
      ...(why === undefined ? {} : { why }),
    });
  }

  /**
   * A step of the browser itself. HistoryEntry has no such kind: it reads as a click on the browser.
   * `left` = the address a back step went away from; `why` = the reason it failed.
   */
  browser(
    name: string,
    outcome: HistoryEntry["outcome"],
    { left, why }: { left?: string | undefined; why?: string | undefined } = {},
  ): void {
    const reason = why === undefined ? {} : { why };
    this.entries.push({ kind: "click", role: "browser", name, outcome, ...reason });
    if (outcome === "state changed") {
      this.moves += 1;
      if (left !== undefined) this.left.add(left);
    }
    this.lastFill = undefined;
  }

  /** A wait: for what, and whether it came. `progress` = the page changed meanwhile. */
  waited(
    text: string | undefined,
    came: boolean,
    { progress, why }: { progress: boolean; why?: string | undefined },
  ): void {
    const done = progress ? "state changed" : "no visible change";
    const reason = why === undefined ? {} : { why };
    const outcome = came ? done : "failed";
    this.entries.push({ kind: "wait", role: "browser", name: text ?? "", outcome, ...reason });
  }

  /** The run went back from this address before, as from a wrong page. */
  hasLeft(url: string): boolean {
    return this.left.has(url);
  }

  /** Every step, oldest first. */
  all(): readonly HistoryEntry[] {
    return this.entries;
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

  /** The last steps as they will be listed once this one has worked. */
  withStep(
    step: Pick<Executed, "from" | "to" | "candidate" | "resolved" | "label">,
  ): HistoryEntry[] {
    const entry = entryOf({ ...step, progress: true, busy: false });
    return [...this.entries, entry].slice(-SHOWN_STEPS);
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
    /** The page was still at work on the step. */
    busy?: boolean;
  }): boolean {
    const { from, to, candidate, resolved } = args;
    const kind = resolved.action.kind;
    // A select or a field may already hold something, so its first success counts although no flag flips.
    const firstSet = isValueAction(kind) && !this.done.has(stepKey(from, candidate));
    const progress =
      firstSet ||
      from.state.hash !== to.state.hash ||
      statusSignature(from) !== statusSignature(to) ||
      pixelsChanged(from, to) ||
      args.contentChanged === true;
    this.lastFill = kind === "fill" ? stepKey(from, candidate) : undefined;
    if (kind !== "goto" && kind !== "back" && kind !== "wait") {
      this.entries.push(entryOf({ ...args, progress, busy: args.busy === true }));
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

type Executed = {
  from: Observation;
  to: Observation;
  candidate: Candidate;
  resolved: ResolvedAction;
  label?: string;
  progress: boolean;
  busy: boolean;
};

function entryOf({ from, to, candidate, resolved, label, progress, busy }: Executed): HistoryEntry {
  const kind = resolved.action.kind as HistoryEntry["kind"];
  const step = stepEntry({ kind, candidate, resolved, label });
  if (!progress) {
    return { ...step, outcome: "no visible change", ...(busy ? { why: STILL_AT_WORK } : {}) };
  }
  const left = kind === "click" ? stateAfter(from, to, candidate) : {};
  return { ...step, outcome: "state changed", ...left };
}

/** What was typed or chosen: a variable's placeholder, or text that is no variable's value. */
function valueOf({ action, typed }: ResolvedAction): Pick<HistoryEntry, "placeholder" | "text"> {
  const placeholder = "value" in action ? action.value : undefined;
  return {
    ...(placeholder === undefined ? {} : { placeholder }),
    ...(typed === undefined ? {} : { text: typed }),
  };
}

/** A step as history shows it, without its outcome. */
function stepEntry(args: {
  kind: HistoryEntry["kind"];
  candidate: Pick<Candidate, "role" | "name" | "locator"> &
    Partial<Pick<Candidate, "source" | "context">>;
  resolved?: ResolvedAction;
  label?: string;
}): Omit<HistoryEntry, "outcome"> {
  const { kind, candidate, resolved, label } = args;
  // Vision targets are only known by position; their region signature would just confuse a model.
  const at = candidate.source === "vision" ? pointOf(candidate.locator) : undefined;
  return {
    kind,
    role: candidate.role,
    name: at ? "" : candidate.name,
    ...(candidate.context === undefined ? {} : { context: candidate.context }),
    ...(at ? { at } : {}),
    ...(at && label ? { label } : {}),
    ...(resolved ? valueOf(resolved) : {}),
  };
}

/** Where a vision target is, as models are told. */
function pointOf(locator: string): string | undefined {
  const at = /^xy=(\d+),(\d+)$/.exec(locator);
  return at ? `x=${at[1]},y=${at[2]}` : undefined;
}

/** Per origin, not per state: filling a field often changes the state (a button appears). */
function stepKey(observation: Observation, candidate: Candidate): string {
  return `${observation.state.origin}|${candidate.role}|${candidate.locator}`;
}

function replayedEntry({ action, from, to, sideEffect }: Transition): HistoryEntry {
  if (action.kind === "wait") {
    const name = action.text ?? "";
    return { kind: "wait", role: "browser", name, outcome: "state changed" };
  }
  if (!("target" in action)) {
    const name = action.kind === "goto" ? `Opened ${action.url}` : "Back";
    return { kind: "click", role: "browser", name, outcome: "state changed" };
  }
  const { kind, target, value, literal } = action;
  return {
    kind,
    role: target.role,
    ...namedAs(target),
    ...(value === undefined ? {} : { placeholder: value }),
    ...(literal === undefined || kind === "press" ? {} : { text: literal }),
    outcome: sideEffect || !sameState(from, to) ? "state changed" : "no visible change",
  };
}

function namedAs(target: ActionTarget): Pick<HistoryEntry, "name" | "at" | "label"> {
  const at = pointOf(target.locator);
  if (at === undefined) return { name: target.name };
  const label = target.visibleText ?? target.label;
  return { name: "", at, ...(label === undefined ? {} : { label }) };
}
