import type { Action, Goal } from "@desirepath/core";
import { isWrongPage, openable } from "./address.js";
import type { ActParts } from "./actAndRecord.js";
import { pageChanged } from "./pageChange.js";
import type { RunHistory } from "./RunHistory.js";
import type { Observation, StateObserver } from "./StateObserver.js";
import type { TraceRecorder } from "./TraceRecorder.js";
import { toTransition } from "./toTransition.js";

export type BrowserStep = {
  goal: Goal;
  from: Observation;
  history: RunHistory;
  trace: TraceRecorder;
  stepNo: number;
};

type BrowserAction = Extract<Action, { kind: "goto" | "back" }>;

/** `to` = where the browser is now; `why` = the step did not work. */
export type Moved = { to: Observation; progress: boolean; why?: string };

/** The browser's back button, away from a wrong page. */
export function goBack(parts: ActParts, step: BrowserStep, signal: AbortSignal): Promise<Moved> {
  const left = step.from.page?.title || step.from.url;
  const name = `Back, leaving the wrong page: ${left}`;
  return move(parts, step, { action: { kind: "back" }, name }, signal);
}

/** Opens an address of the site; a wrong guess is taken back and remembered as failed. */
export async function openAddress(
  parts: ActParts & { observer: Pick<StateObserver, "linkOrigins"> },
  step: BrowserStep & { address: string },
  signal: AbortSignal,
): Promise<Moved> {
  const { address, from, history } = step;
  const name = `Open the address ${address}`;
  const allowed = openable(address, from.url, await parts.observer.linkOrigins());
  if ("refused" in allowed) {
    history.browser(`${name} (it ${allowed.refused})`, "failed");
    return { to: from, progress: false, why: `the address ${allowed.refused}` };
  }
  const { url } = allowed;
  return move(parts, step, { action: { kind: "goto", url }, name, wrong: isWrongPage }, signal);
}

async function move(
  parts: ActParts,
  step: BrowserStep,
  does: {
    action: BrowserAction;
    name: string;
    wrong?: (to: Observation, url: string) => boolean;
  },
  signal: AbortSignal,
): Promise<Moved> {
  const { goal, from, history } = step;
  const { action, name } = does;
  const outcome = await parts.actor.act({ exec: action, role: "" }, signal);
  if (!outcome.ok) {
    history.browser(name, "failed");
    return { to: await parts.observer.observe(signal), progress: false, why: "it failed" };
  }
  const to = await parts.observer.observe(signal);
  if (action.kind === "goto" && does.wrong?.(to, action.url)) {
    history.browser(`${name} (no such page)`, "failed");
    await parts.actor.act({ exec: { kind: "back" }, role: "" }, signal);
    const back = await parts.observer.observe(signal);
    return { to: back, progress: false, why: "there is no such page" };
  }
  const progress = pageChanged(from, to);
  const left = action.kind === "back" ? from.url : undefined;
  history.browser(name, progress ? "state changed" : "no visible change", left);
  await parts.dataset.capture(step.stepNo);
  const resolved = { action, exec: action, usedLlm: false };
  await step.trace.record(toTransition({ goal, from, to, resolved, outcome, decidedBy: "llm" }));
  return { to, progress };
}
