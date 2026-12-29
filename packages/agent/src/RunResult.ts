import type { DecidedBy, StateFingerprint, Transition } from "@desirepath/core";
import type { GoalRoute } from "@desirepath/memory";
import type { Observation } from "./StateObserver.js";
import type { StepClock } from "./StepClock.js";

/**
 * What one run cost and saved. `byRung` counts executed steps by the rung that decided them IN THIS
 * RUN ("graph" = replayed without a model). A stored edge keeps `decidedBy` of how it was first
 * learned; the transitions in a result carry the per-run rung (docs/decisions/003-self-loops.md).
 */
export type RunMetrics = {
  /** Steps executed by this run. */
  steps: number;
  /** Steps replayed from the graph without any model (byRung.graph). */
  replayedSteps: number;
  /** Steps the last model-driven run of this goal needed (before loop erasure); null if never learned. */
  recordedSteps: number | null;
  /** Duration of that learning run; null if never learned. */
  recordedDurationMs: number | null;
  /** Wall time of this run. */
  durationMs: number;
  /** recordedSteps - steps for a successful run, never negative. */
  savedSteps: number;
  /** recordedDurationMs - durationMs for a successful run, never negative. */
  savedMs: number;
  llmCalls: number;
  byRung: Record<DecidedBy, number>;
  /** Wall time of each executed step (decision + action + settle), in order. */
  stepMs: number[];
  /** What the run waited for, in ms per phase; a little time belongs to none. */
  phaseMs: StepClock["phases"];
  /** `stopped` = why what was learned before did not carry this run to its end; `notKept` = why nothing was learned. */
  repeat: { stopped?: string | undefined; notKept?: string | undefined };
};

/** A finished run before metrics are attached (StepLoop / RunOrchestrator output). */
export type RunOutcome = {
  success: boolean;
  /** Actions executed successfully. */
  steps: number;
  /** LLM requests made: decisions, goal checks, text fills. One asked ahead in vain is not in it. */
  llmCalls: number;
  transitions: Transition[];
  /** Why the run stopped, e.g. "goal reached", "max steps", "no decision: ...". */
  reason: string;
  /** Why a repeat had to hand over to the model. */
  handedOver?: string | undefined;
  /** Recovery attempts made (back to a known good state, then retry); absent = none. */
  recoveries?: number;
  /** The page the run ended on. */
  goalState?: StateFingerprint;
  /** Words of the final page that prove the goal (planner's verdict only). */
  evidence?: string[];
  /** The goal counts as reached although something speaks against it: never replayed. */
  doubtful?: true;
  /** The steps that led here: `transitions` without the dead ends recovery went back from. */
  path?: Transition[];
  /** Known routes this run tried that did not lead to the goal. */
  outdated?: GoalRoute[];
  /** Those of them that were followed to their end: they do not prove the goal. */
  refuted?: GoalRoute[];
  /** The site asked for proof of a human (CAPTCHA); the run stopped there. */
  humanCheck?: true;
};

/** What one StepLoop run reports to the orchestrator. */
export type LoopOutcome = Omit<RunOutcome, "goalState"> & {
  /** Ended without success and without a denied irreversible action: recovery may help. */
  stuck: boolean;
  /** Where the page was when the loop ended. */
  final?: Observation;
};

export type RunResult = RunOutcome & { recoveries: number; metrics: RunMetrics };

/** How a plan phase ends; `trouble` as in PlanOutcome. */
export type End = Pick<LoopOutcome, "success" | "stuck" | "reason" | "evidence" | "doubtful"> & {
  trouble?: string;
};

export const REACHED: End = { success: true, stuck: false, reason: "goal reached" };
export const OUT_OF_STEPS: End = { success: false, stuck: false, reason: "max steps reached" };
export const unproven = (reason: string): End => ({ success: false, stuck: false, reason });
export const DENIED: End = { success: false, stuck: false, reason: "irreversible action denied" };
export const stuck = (reason: string, trouble?: string): End => ({
  success: false,
  stuck: true,
  reason,
  ...(trouble === undefined ? {} : { trouble }),
});
