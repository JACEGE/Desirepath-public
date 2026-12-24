import { setTimeout as sleep } from "node:timers/promises";
import {
  type ActionTarget,
  type StateFingerprint,
  type Transition,
  sameState,
} from "@desirepath/core";
import { observeEffect } from "./effect.js";
import { pageChanged } from "./pageChange.js";
import { findCandidate, isVisualEdge } from "./replayTarget.js";
import type { Observation, StateObserver } from "./StateObserver.js";
import type { StepActor } from "./StepActor.js";

/** How long a page may take to become what was recorded: a model call would take about as long. */
const PATIENCE_MS = 2000;
const PAUSE_MS = 100;

export type Expected = {
  before: Observation;
  edge: Transition;
  /** The state the step led to when it was recorded. */
  state: StateFingerprint;
  /** The step after it; absent = the route ends here and only the recorded state will do. */
  next?: Transition;
};

/**
 * The page after a replayed step, watched until the next step can be done on it. A page that builds
 * up in several looks was recorded in one of them and may be met in another, so what counts is the
 * control the next step needs, provided the page moved at all if it did then.
 */
export async function arrive(
  parts: { observer: Pick<StateObserver, "observe">; actor: Pick<StepActor, "answer"> },
  expected: Expected,
  signal: AbortSignal,
): Promise<{ observation: Observation; ok: boolean }> {
  const { before, edge } = expected;
  const step = { from: before, kind: edge.action.kind, busy: false };
  let { to: observation } = await observeEffect(parts, step, signal);
  const deadline = performance.now() + PATIENCE_MS;
  while (!isReady(observation, expected) && performance.now() < deadline) {
    await sleep(PAUSE_MS, undefined, { signal });
    observation = await parts.observer.observe(signal);
  }
  const ok = isReady(observation, expected) || sameState(observation.state, expected.state);
  return { observation, ok };
}

function isReady(now: Observation, { before, edge, state, next }: Expected): boolean {
  const asRecorded = sameState(now.state, state);
  if (!next) return asRecorded;
  if (!("target" in next.action) || isVisualEdge(next)) return asRecorded;
  if (asRecorded) return findCandidate(now.candidates, next.action.target) !== undefined;
  const moved = sameState(edge.from, edge.to) || pageChanged(before, now);
  return moved && now.state.origin === state.origin && offers(now, next.action.target);
}

/** Exactly the recorded control, not one that is merely similar. */
function offers(now: Observation, { role, locator }: ActionTarget): boolean {
  return now.candidates.some(
    (c) => c.source === "dom" && c.locator === locator && c.role === role && !c.status?.disabled,
  );
}
