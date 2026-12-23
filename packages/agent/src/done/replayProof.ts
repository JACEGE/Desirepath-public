import type { Page } from "playwright";
import type { AgentDeps } from "../AgentDeps.js";
import type { AgentConfig } from "../config.js";
import { shownPage } from "../planRequest.js";
import { maskDeep } from "../privacy/maskDeep.js";
import { placeholderMask } from "../privacy/privateDeps.js";
import type { ReplayerOptions } from "../Replayer.js";
import type { Observation } from "../StateObserver.js";
import { showsEvidence } from "./doneEvidence.js";
import type { PageLog } from "./PageLog.js";
import { pageTrouble } from "./pageTrouble.js";

/**
 * Whether a replayed goal is really reached. Compared as it is stored: with the names of variables,
 * however the page spells their values.
 */
export function replayProof(parts: {
  page: Page;
  isDone: AgentDeps["isDone"];
  config: Pick<AgentConfig, "variables">;
  task: string;
  pages: Pick<PageLog, "atStart">;
}): ReplayerOptions["proves"] {
  const { page, isDone, pages } = parts;
  const mask = placeholderMask(parts.config.variables);
  const task = mask.text(parts.task);
  const show = (o: Observation) => maskDeep(mask, { page: shownPage(o), candidates: o.candidates });
  return async (observation, evidence) => {
    if (isDone && !(await isDone(page))) return false;
    const now = show(observation);
    const { atStart } = pages;
    const trouble = pageTrouble(task, now.page, atStart && show(atStart).page, evidence);
    return trouble.length === 0 && showsEvidence(now, evidence);
  };
}
