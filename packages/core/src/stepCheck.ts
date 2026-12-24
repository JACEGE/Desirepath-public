import type { Candidate } from "./candidate.js";
import type { HistoryEntry } from "./history.js";
import type { PageEvidence, PlanStep } from "./plan.js";

/**
 * What seems wrong with a planned step. `differs` = it takes another item, account, option or value
 * than the task asks for; `first` = something else on the page has to be switched or opened before it.
 */
export type StepConcern = "differs" | "first";

export type StepObjection = { step: PlanStep; concern: StepConcern };

export type StepCheckRequest = {
  /** The task exactly as the user wrote it. */
  task: string;
  /** The page the steps are done on. */
  page: PageEvidence;
  candidates: readonly Candidate[];
  /** Steps of the current run, oldest first. */
  history: readonly HistoryEntry[];
  steps: readonly PlanStep[];
  /** The only step is the very next one: `first` can be told, too. */
  next: boolean;
  missing?: readonly string[];
};

/** Compares planned steps with the task before they do harm; one answer for all of them. */
export interface StepChecker {
  check(req: StepCheckRequest, signal: AbortSignal): Promise<StepObjection[]>;
}
