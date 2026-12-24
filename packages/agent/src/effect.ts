import type { Action } from "@desirepath/core";
import { visiblyChanged } from "./pageChange.js";
import type { Observation, StateObserver } from "./StateObserver.js";
import type { StepActor } from "./StepActor.js";

export type Effect = {
  to: Observation;
  /** The page was still at work on the step when it was no longer waited for. */
  busy: boolean;
};

/**
 * The page after a step. While nothing shows an effect, what the step asked a server for is waited for
 * first. Typing is left out: its effect is the text itself, and the request only a suggestion.
 */
export async function observeEffect(
  parts: { actor: Pick<StepActor, "answer">; observer: Pick<StateObserver, "observe"> },
  step: { from: Observation; kind: Action["kind"]; busy: boolean },
  signal: AbortSignal,
): Promise<Effect> {
  const { from, kind, busy } = step;
  const to = await parts.observer.observe(signal);
  if (kind === "fill" || visiblyChanged(from, to) || from.frame !== to.frame) return { to, busy };
  const answer = await parts.actor.answer(signal);
  if (answer === "none") return { to, busy };
  return { to: await parts.observer.observe(signal), busy: busy || answer === "late" };
}
