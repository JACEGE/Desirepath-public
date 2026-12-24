import type {
  PartChecker,
  Perceiver,
  Planner,
  Scripter,
  StepChecker,
  StepGrounder,
} from "@desirepath/core";
import type {
  DecisionRecorder,
  GoalJudge,
  Logger,
  PlaceholderTextFiller,
  Rung,
} from "@desirepath/decision";
import type { GoalNormalizer, SqliteGraphStore } from "@desirepath/memory";
import type { IsDone } from "./GoalChecker.js";
import type { ConfirmFn } from "./irreversible.js";
import type { VisionSession } from "./vision/index.js";

export type AgentDeps = {
  /**
   * Plan phase between replay and the cascade: one planner call for the foreseeable steps, located
   * by the grounder. Used when both are set: the planner's verdict is then the done-check (goalJudge
   * is ignored) and the cascade only gets a few steps when the planner is stuck.
   */
  planner?: Planner;
  grounder?: StepGrounder;
  /** Finds what proves a planner's "done"; without it the planner has to name the proofs itself. */
  partChecker?: PartChecker;
  /** Compares planned steps with the task; the planner then answers what it objects to. */
  stepChecker?: StepChecker;
  /** Writes a short script for a planned step that does not work, before the cascade is asked. */
  scripter?: Scripter;
  /** Decision rungs in order (e.g. [{name:"llm", model: new LlmDecisionModel(...)}]). */
  rungs: readonly Rung[];
  /** Fills form fields; required as soon as a goal needs typing. */
  textFiller: PlaceholderTextFiller;
  /** LLM "done?" check for setups without a planner, when no isDone predicate is given. */
  goalJudge?: GoalJudge;
  /**
   * Rungs used for recovery retries instead of `rungs` (e.g. a stronger model, with the vision rung
   * if wanted). Absent = retries use the same rungs. See docs/decisions/006-recovery.md.
   */
  recoveryRungs?: readonly Rung[];
  /** Caller-provided goal predicate; wins over goalJudge. */
  isDone?: IsDone;
  /** Asked before irreversible actions (buy/send/delete...); default deny. */
  confirm?: ConfirmFn;
  perceiver?: Perceiver;
  /**
   * Rung 4 support: when set, DOM-less pages are perceived visually (see vision/FallbackPerceiver).
   * The vision rung itself goes into `rungs` (withVisionRung); createDefaultDeps wires both.
   */
  vision?: VisionSession;
  /** Defaults to a SqliteGraphStore at config.dbPath, closed by Agent.close(). */
  store?: SqliteGraphStore;
  /** Maps goal text to the canonical goal; defaults to the rule-based normalizer. */
  goalNormalizer?: GoalNormalizer;
  decisionRecorder?: DecisionRecorder;
  logger?: Logger;
};
