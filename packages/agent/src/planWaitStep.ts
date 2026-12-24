import { sameState } from "@desirepath/core";
import type { ActParts } from "./actAndRecord.js";
import type { PageWait } from "./PageWait.js";
import { pageChanged } from "./pageChange.js";
import type { BrowserStep, Moved } from "./planBrowserStep.js";
import { toTransition } from "./toTransition.js";

/** A planned wait. Only one that something came of is a step for the graph. */
export async function waitForPage(
  parts: Pick<ActParts, "dataset"> & { wait: Pick<PageWait, "untilPlanned"> },
  step: BrowserStep & { text: string | undefined },
  signal: AbortSignal,
): Promise<Moved> {
  const { goal, from, history, text, stepNo } = step;
  const { to, came, why, durationMs, first } = await parts.wait.untilPlanned(text, from, signal);
  const progress = pageChanged(from, to);
  history.waited(text, came, { progress, why });
  if (!came) return { to, progress, why: why ?? "it did not come", free: first === true };
  if (progress) {
    await parts.dataset.capture(stepNo);
    const action = { kind: "wait", ...(text === undefined ? {} : { text }) } as const;
    // A wait that ends in the state it began in is no detour that a replay could leave out.
    const outcome = { durationMs, sideEffect: sameState(from.state, to.state) };
    await step.trace.record(
      toTransition({ goal, from, to, resolved: { action }, outcome, decidedBy: "llm" }),
    );
  }
  return { to, progress };
}
