import type { DecidedBy, Transition } from "@desirepath/core";
import type { Observation } from "./StateObserver.js";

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
};

/** A finished run before metrics are attached (StepLoop / RunOrchestrator output). */
export type RunOutcome = {
  success: boolean;
  /** Actions executed successfully. */
  steps: number;
  /** LLM requests made: decisions, goal checks, text fills. */
  llmCalls: number;
  transitions: Transition[];
  /** Why the run stopped, e.g. "goal reached", "max steps", "no decision: ...". */
  reason: string;
  /** Recovery attempts made (back to a known good state, then retry); absent = none. */
  recoveries?: number;
  /** The site asked for proof of a human (CAPTCHA); the run stopped there. */
  humanCheck?: true;
};

/** What one StepLoop run reports to the orchestrator. */
export type LoopOutcome = RunOutcome & {
  /** Ended without success and without a denied irreversible action: recovery may help. */
  stuck: boolean;
  /** Where the page was when the loop ended. */
  final?: Observation;
};

export type RunResult = RunOutcome & { recoveries: number; metrics: RunMetrics };
