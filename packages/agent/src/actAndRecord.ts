import type { Candidate, DecidedBy, Goal } from "@desirepath/core";
import type { ResolvedAction } from "./ActionResolver.js";
import type { DatasetRecorder } from "./DatasetRecorder.js";
import { observeEffect } from "./effect.js";
import { textChanged } from "./pageChange.js";
import type { RunHistory } from "./RunHistory.js";
import type { Observation, StateObserver } from "./StateObserver.js";
import type { Failure, StepActor } from "./StepActor.js";
import type { TraceRecorder } from "./TraceRecorder.js";
import { toTransition } from "./toTransition.js";

export type ActParts = {
  actor: Pick<StepActor, "act" | "answer">;
  observer: Pick<StateObserver, "observe">;
  dataset: DatasetRecorder;
};

export type GatedStep = {
  goal: Goal;
  from: Observation;
  candidate: Candidate;
  resolved: ResolvedAction;
  decidedBy: DecidedBy;
  history: RunHistory;
  trace: TraceRecorder;
  /** Number of this step within the loop, for the dataset. */
  stepNo: number;
  /** The model's description of a vision target. */
  label?: string;
};

export type Acted =
  /** `busy` = without progress so far, but the page is still at work on it. */
  { ok: true; to: Observation; progress: boolean; busy: boolean } | Failure;

/** Runs an already gated step, observes the result and records it in history and graph. */
export async function actAndRecord(
  parts: ActParts,
  step: GatedStep,
  signal: AbortSignal,
): Promise<Acted> {
  const { goal, from, candidate, resolved, decidedBy } = step;
  const outcome = await parts.actor.act({ exec: resolved.exec, role: candidate.role }, signal);
  if (!outcome.ok) return outcome;
  const { kind } = resolved.action;
  const { to, busy } = await observeEffect(
    parts,
    { from, kind, busy: outcome.busy === true },
    signal,
  );
  const progress = step.history.record({
    from,
    to,
    candidate,
    resolved,
    label: step.label,
    contentChanged: textChanged(from, to),
    busy,
  });
  await parts.dataset.capture(step.stepNo);
  const transition = toTransition({ goal, from, to, resolved, outcome, decidedBy });
  await step.trace.record(transition, from.pathHash);
  return { ok: true, to, progress, busy };
}
