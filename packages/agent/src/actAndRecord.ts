import type { Candidate, DecidedBy, Goal } from "@desirepath/core";
import type { ResolvedAction } from "./ActionResolver.js";
import type { DatasetRecorder } from "./DatasetRecorder.js";
import type { RunHistory } from "./RunHistory.js";
import type { Observation, StateObserver } from "./StateObserver.js";
import type { StepActor } from "./StepActor.js";
import type { TraceRecorder } from "./TraceRecorder.js";
import { toTransition } from "./toTransition.js";

export type ActParts = {
  actor: Pick<StepActor, "act">;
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
  /** Count changed page text as an effect (something no control shows). */
  countContent?: boolean;
};

export type Acted = { ok: true; to: Observation; progress: boolean } | { ok: false; error: string };

/** An empty or missing digest means "unknown", never "unchanged" or "changed". */
function textChanged(from: Observation, to: Observation): boolean {
  const before = from.page?.digest;
  const after = to.page?.digest;
  return Boolean(before && after) && before !== after;
}

/** Runs an already gated step, observes the result and records it in history and graph. */
export async function actAndRecord(
  parts: ActParts,
  step: GatedStep,
  signal: AbortSignal,
): Promise<Acted> {
  const { goal, from, candidate, resolved, decidedBy } = step;
  const outcome = await parts.actor.act({ exec: resolved.exec, role: candidate.role }, signal);
  if (!outcome.ok) return { ok: false, error: outcome.error };
  const to = await parts.observer.observe(signal);
  const progress = step.history.record({
    from,
    to,
    candidate,
    resolved,
    label: step.label,
    contentChanged: step.countContent === true && textChanged(from, to),
  });
  await parts.dataset.capture(step.stepNo);
  await step.trace.record(toTransition({ goal, from, to, resolved, outcome, decidedBy }));
  return { ok: true, to, progress };
}
