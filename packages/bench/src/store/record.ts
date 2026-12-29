import { z } from "zod";
import { AheadCallSchema } from "../ahead/aheadCall.js";

export const SYSTEMS = [
  "desirepath",
  "stagehand",
  "stagehand-cache",
  "stagehand-v4",
  "stagehand-v4-tuned",
] as const;
export type SystemId = (typeof SYSTEMS)[number];

export const COLD_ONLY: ReadonlySet<SystemId> = new Set([
  "stagehand",
  "stagehand-v4",
  "stagehand-v4-tuned",
]);

const RunFields = z.object({
  task: z.string(),
  system: z.enum(SYSTEMS),
  rep: z.number().int().positive(),
  /** 1 = cold (fresh DB / cache), 2 = warm (same state as run 1). COLD_ONLY systems only have run 1. */
  run: z.union([z.literal(1), z.literal(2)]),
  /** Verdict of the independent checker on the final page state. */
  success: z.boolean(),
  checkDetail: z.string(),
  /** The system's own claim (not used for success). */
  claimedDone: z.boolean(),
  wallMs: z.number(),
  llmCalls: z.number(),
  jevCalls: z.number(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  cacheReadTokens: z.number(),
  cacheWriteTokens: z.number(),
  costUsd: z.number(),
  estimatedCalls: z.number(),
  steps: z.number(),
  rungs: z.record(z.string(), z.number()).optional(),
  phaseMs: z.record(z.string(), z.number()).optional(),
  repeat: z.object({ stopped: z.string().optional(), notKept: z.string().optional() }).optional(),
  reason: z.string(),
  /** Why it did not succeed, when it did not. */
  failureReason: z.string().optional(),
  /** trackFirst tasks: ms from goal start until the checker first passed, and LLM calls made by then. */
  firstFoundMs: z.number().optional(),
  llmCallsAtFound: z.number().optional(),
  finalUrl: z.string(),
  finishedAt: z.string(),
  ahead: z.array(AheadCallSchema).optional(),
});

export const RunRecordSchema = RunFields.refine((r) => r.run === 1 || !COLD_ONLY.has(r.system), {
  message: "this system has no warm run",
  path: ["run"],
});
export type RunRecord = z.infer<typeof RunRecordSchema>;

export const recordKey = (r: Pick<RunRecord, "task" | "system" | "rep" | "run">): string =>
  `${r.task}|${r.system}|${r.rep}|${r.run}`;
