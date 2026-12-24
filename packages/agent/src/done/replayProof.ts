import type { Page } from "playwright";
import type { PartChecker } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import type { AgentDeps } from "../AgentDeps.js";
import type { AgentConfig } from "../config.js";
import { visiblyChanged } from "../pageChange.js";
import { placeholderMask } from "../privacy/privateDeps.js";
import type { Replayed, ReplayVerdict, ReplayerOptions } from "../Replayer.js";
import { showsEvidence } from "./doneEvidence.js";
import type { PageLog } from "./PageLog.js";
import { pageTrouble } from "./pageTrouble.js";
import { showsAllParts, shownInWords } from "./replayedParts.js";

/**
 * Whether a replayed goal is really reached. Compared as it is stored: with the names of variables,
 * however the page spells their values. Every step had the effect it was recorded with by then, so the
 * stored words of the page settle it. Where there are none, or where pixels had a part in it, the
 * steps and the page are held against the task again.
 */
export function replayProof(parts: {
  page: Page;
  isDone: AgentDeps["isDone"];
  config: Pick<AgentConfig, "variables">;
  task: string;
  pages: Pick<PageLog, "atStart">;
  checker: PartChecker | undefined;
  logger: Logger;
}): ReplayerOptions["proves"] {
  const { page, isDone, pages, checker, logger } = parts;
  const mask = placeholderMask(parts.config.variables);
  const task = mask.text(parts.task);
  const startPage = () => pages.atStart && shownInWords(mask, pages.atStart);

  const speaksAgainst = ({ observation, evidence }: Replayed): boolean => {
    const now = shownInWords(mask, observation);
    const trouble = pageTrouble(task, now.page, startPage()?.page, evidence);
    return trouble.length > 0 || !showsEvidence(now, evidence);
  };

  const weighParts = async (replayed: Replayed, signal: AbortSignal): Promise<ReplayVerdict> => {
    if (!checker) {
      const { atStart } = pages;
      const isNew = atStart !== undefined && visiblyChanged(atStart, replayed.observation);
      return isNew && !replayed.pixels ? "proved" : "unproved";
    }
    try {
      const known = { checker, mask, task, start: startPage() };
      return (await showsAllParts(replayed, known, signal)) ? "proved" : "unproved";
    } catch (error) {
      if (signal.aborted) throw error;
      logger.warn("checking a replayed goal failed", { error: String(error) });
      return "unchecked";
    }
  };

  return async (replayed, signal) => {
    if (isDone && !(await isDone(page))) return "unproved";
    if (speaksAgainst(replayed)) return "unproved";
    const settled = isDone !== undefined || (replayed.evidence.length > 0 && !replayed.pixels);
    return settled ? "proved" : weighParts(replayed, signal);
  };
}
