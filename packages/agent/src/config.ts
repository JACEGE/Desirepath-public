import { DEFAULT_THRESHOLDS } from "@desirepath/decision";
import { z } from "zod";

const positiveMs = z.number().int().positive();

export const AgentConfigSchema = z.object({
  /** Per-rung confidence needed to accept a choice (see decision/thresholds.ts). */
  thresholds: z
    .object({
      ranker: z.number().min(0).max(1).default(DEFAULT_THRESHOLDS.ranker),
      llm: z.number().min(0).max(1).default(DEFAULT_THRESHOLDS.llm),
      vision: z.number().min(0).max(1).default(DEFAULT_THRESHOLDS.vision),
    })
    .prefault({}),
  timeouts: z
    .object({
      /** Perceiving one page state. */
      perceiveMs: positiveMs.default(5_000),
      /** One browser action (click/fill/goto ...). */
      actionMs: positiveMs.default(5_000),
      /** Waiting for load + DOM quiet after an action. */
      settleMs: positiveMs.default(5_000),
      /** Whole run. */
      runMs: positiveMs.default(120_000),
    })
    .prefault({}),
  /** Adaptive settle after each action: DOM must be mutation-free for quietMs (capped at maxQuietMs). */
  settle: z
    .object({
      quietMs: z.number().int().nonnegative().default(10),
      maxQuietMs: positiveMs.default(1_500),
    })
    .prefault({}),
  /** goto shortcut edges to every state with a stable URL (docs/decisions/003-self-loops.md, PLAN: Shortcuts). */
  shortcuts: z
    .object({
      enabled: z.boolean().default(true),
      /** Assumed duration of a goto before it was measured. */
      gotoDurationMs: positiveMs.default(1_500),
      /** Optimistic prior success rate until the shortcut was replayed. */
      successRate: z.number().min(0).max(1).default(0.9),
    })
    .prefault({}),
  /** Back to a known good state and retry when the loop gets stuck (docs/decisions/006-recovery.md). */
  recovery: z
    .object({
      enabled: z.boolean().default(true),
      /** Retries per run, taken from the global step budget and the run timeout. */
      maxAttempts: z.number().int().nonnegative().default(2),
      /** Use deps.recoveryRungs (e.g. a stronger model) on retries when they are provided. */
      escalate: z.boolean().default(true),
    })
    .prefault({}),
  /** Visual candidates next to DOM ones (docs/decisions/007-hybrid-perception.md). */
  hybrid: z
    .object({
      mode: z.enum(["auto", "always", "off"]).default("auto"),
      /** Visual candidates added to one state at most. */
      maxExtras: z.number().int().positive().default(12),
    })
    .prefault({}),
  /** Re-plans allowed per replay before control goes back to the decision cascade. */
  maxReplans: z.number().int().nonnegative().default(3),
  maxSteps: z.number().int().positive().default(15),
  /** Cascade steps per turn when the planner is stuck, before it is asked again. */
  planFallbackSteps: z.number().int().positive().default(4),
  /** M8 hook: save screenshot + labelled boxes after every step. Off by default. */
  collectVisionData: z.boolean().default(false),
  /** SQLite file for the navigation graph; ":memory:" for throwaway runs. */
  dbPath: z.string().default("desirepath.db"),
  datasetDir: z.string().default("datasets"),
  /** Values for form fields, by name (e.g. email, password). Never stored in the graph. */
  variables: z.record(z.string(), z.string()).default({}),
  /** Dataset folder name; random when omitted. */
  runId: z.string().min(1).optional(),
});

export type AgentConfig = z.output<typeof AgentConfigSchema>;
export type AgentConfigInput = z.input<typeof AgentConfigSchema>;

export function parseAgentConfig(input: AgentConfigInput = {}): AgentConfig {
  return AgentConfigSchema.parse(input);
}
