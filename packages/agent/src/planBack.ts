import type { Goal } from "@desirepath/core";
import type { ActParts } from "./actAndRecord.js";
import { pageChanged } from "./pageChange.js";
import type { RunHistory } from "./RunHistory.js";
import type { Observation } from "./StateObserver.js";
import type { TraceRecorder } from "./TraceRecorder.js";
import { toTransition } from "./toTransition.js";

export type BackStep = {
  goal: Goal;
  from: Observation;
  history: RunHistory;
  trace: TraceRecorder;
  stepNo: number;
};

/** The browser's back button, away from a wrong page; null = the browser could not do it. */
export async function goBack(
  parts: ActParts,
  step: BackStep,
  signal: AbortSignal,
): Promise<{ to: Observation; progress: boolean } | null> {
  const { goal, from, history } = step;
  const resolved = { action: { kind: "back" }, exec: { kind: "back" }, usedLlm: false } as const;
  const outcome = await parts.actor.act({ exec: resolved.exec, role: "" }, signal);
  const left = from.page?.title || from.url;
  if (!outcome.ok) {
    history.back(left, "failed");
    return null;
  }
  const to = await parts.observer.observe(signal);
  const progress = pageChanged(from, to);
  history.back(left, progress ? "state changed" : "no visible change");
  await parts.dataset.capture(step.stepNo);
  const transition = toTransition({ goal, from, to, resolved, outcome, decidedBy: "llm" });
  await step.trace.record(transition);
  return { to, progress };
}
