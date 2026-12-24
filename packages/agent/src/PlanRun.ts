import type { Goal, HistoryEntry, PlanRequest, PlanResult, Planner } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import type { DatasetRecorder } from "./DatasetRecorder.js";
import type { DenialLog } from "./DenialLog.js";
import type { ClaimCheck } from "./done/ClaimCheck.js";
import type { GoalChecker } from "./GoalChecker.js";
import type { LoopGuard } from "./LoopGuard.js";
import type { PlanAhead } from "./PlanAhead.js";
import type { PlanStepResult, PlanStepRunner } from "./PlanStepRunner.js";
import { type End, type LoopOutcome, stuck } from "./RunResult.js";
import type { Observation, StateObserver } from "./StateObserver.js";
import type { StepWatch } from "./steps/StepWatch.js";
import type { StuckSteps } from "./StuckSteps.js";
import type { TraceRecorder } from "./TraceRecorder.js";

export type PlanLoopParts = {
  planner: Planner;
  runner: Pick<PlanStepRunner, "run">;
  observer: Pick<StateObserver, "observe" | "hasBlindSpots">;
  /** Asks the caller's isDone only: without one the planner gives the verdict. */
  checker: GoalChecker;
  hasIsDone: boolean;
  trace: TraceRecorder;
  dataset: DatasetRecorder;
  denials: DenialLog;
  /** What the planner is shown of a page, with every variable's value masked. */
  request: (observation: Observation, history: readonly HistoryEntry[]) => PlanRequest;
  /** Weighs the planner's "done"; a new one for every phase. */
  newClaim: () => ClaimCheck;
  /** Compares planned steps with the task while they are carried out. */
  watch: StepWatch;
  /** The goal as the user wrote it. */
  task: string;
  maxSteps: number;
  logger: Logger;
};

/**
 * A plan phase's result; `trace` lets the cascade continue the same run. `trouble` = the step it is
 * stuck on; absent when it ended for a reason no single step can fix.
 */
export type PlanOutcome = LoopOutcome & {
  final: Observation;
  trace: TraceRecorder;
  trouble?: string;
};

/** Where one plan phase stands. */
export type PlanRun = {
  goal: Goal;
  observation: Observation;
  guard: LoopGuard;
  /** Replay acted before this phase. */
  actedBefore: boolean;
  maxSteps: number;
  steps: number;
  llmCalls: number;
  /** Plans in a row that changed nothing. */
  fruitless: number;
  /** The last plan led nowhere: the planner should think longer about the next one. */
  careful: boolean;
  /** Asked for while a step's element is still being looked for. */
  ahead: PlanAhead;
  failed: StuckSteps;
  /** Weighs the planner's "done". */
  claim: ClaimCheck;
};

/** What came of a plan. `slip` = it was only written wrong. */
export type Followed = { progress: boolean; end?: End; slip?: boolean };

export const isSlip = (result: PlanStepResult): boolean =>
  result.kind === "replan" && result.slip === true;

/** A plan that was only written wrong needs no more thought once that is said. */
export const needsCare = (fruitless: number, { slip }: Followed): boolean =>
  fruitless > 0 && slip !== true;

/** After an answer without steps: a claim that was turned down may get a quick second answer first. */
export const needsThought = (
  claim: Pick<ClaimCheck, "needsThought">,
  { done }: PlanResult,
): boolean => !done || claim.needsThought;

export const stuckAgain = (run: PlanRun): End =>
  stuck(`the same step failed twice: ${run.failed.trouble}`, run.failed.trouble);
