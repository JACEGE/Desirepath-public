import { type StateFingerprint, type Transition, sameState } from "@desirepath/core";
import { stateKey } from "@desirepath/memory";
import { irreversibleLabel, irreversibleReason } from "./irreversible.js";

const FORM_ROLES = new Set(["checkbox", "radio", "switch"]);

/**
 * A step that changed something a goto cannot take back or must not repeat blindly: the side-effect
 * monitor fired (POST, cookie, storage). Typing, selecting and toggling an input are also flagged
 * `sideEffect` (so loop erasure keeps them), but they are re-doable, so they do not count here.
 */
export function irreversibleStep(t: Transition): boolean {
  const { action } = t;
  const named =
    (action.kind === "click" || action.kind === "press") &&
    (irreversibleReason(action.target) ?? irreversibleLabel(action.target));
  if (named) return true;
  if (!t.sideEffect) return false;
  if (action.kind === "fill" || action.kind === "select" || action.kind === "wait") return false;
  return !(action.kind === "click" && FORM_ROLES.has(action.target.role));
}

/** A state of this run to go back to, and where the trail was when the run stood in it. */
export type RecoveryTarget = {
  state: StateFingerprint;
  /** Index of the first trail step taken from this state (the steps after it are the dead end). */
  index: number;
  /** Stable URL (or the entry URL) to go to; absent = reach it by a planned route. */
  url?: string;
};

export type TargetSearch = {
  trail: readonly Transition[];
  /** Where the run is stuck now; never a target itself. */
  current: StateFingerprint;
  /** Stuck states of earlier attempts; never a target either. */
  deadEnds: ReadonlySet<string>;
  entryUrl: string;
  urlOf: (state: StateFingerprint) => string | undefined;
  /** True when the graph knows a route from this state to a goal target. */
  hasRoute: (state: StateFingerprint) => boolean;
};

export type TargetChoice = {
  targets: RecoveryTarget[];
  /** The latest irreversible step on the trail; set when it ruled out older targets. */
  blockedBy?: Transition;
};

/**
 * Known-good states of this run, latest first, ending with the entry state. A state qualifies when
 * it has a stable URL, a planned route to a goal target, or is where the run started. Only states
 * AFTER the last irreversible step qualify: going back before it would mean redoing it.
 */
export function recoveryTargets(search: TargetSearch): TargetChoice {
  const { trail } = search;
  const lastIrreversible = trail.findLastIndex(irreversibleStep);
  const seen = new Set<string>();
  const targets: RecoveryTarget[] = [];
  for (let index = trail.length - 1; index > lastIrreversible; index--) {
    const state = trail[index]?.from;
    if (!state || seen.has(stateKey(state))) continue;
    seen.add(stateKey(state));
    const target = qualify({ state, index }, search);
    if (target) targets.push(target);
  }
  const blockedBy = lastIrreversible >= 0 ? trail[lastIrreversible] : undefined;
  return { targets, blockedBy };
}

function qualify(at: { state: StateFingerprint; index: number }, s: TargetSearch) {
  const { state, index } = at;
  if (sameState(state, s.current) || s.deadEnds.has(stateKey(state))) return undefined;
  const entry = s.trail[0]?.from;
  const url = entry && sameState(state, entry) ? s.entryUrl : s.urlOf(state);
  return url !== undefined || s.hasRoute(state) ? { state, index, url } : undefined;
}
