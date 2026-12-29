import type { DecidedBy, StateFingerprint } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import { deriveShortcuts, dropAmbiguousUrls, goalRoute } from "@desirepath/memory";
import type { AgentConfig } from "./config.js";
import type { RunMetrics, RunOutcome, RunResult } from "./RunResult.js";
import type { StepClock } from "./StepClock.js";
import type { StateUrlLog } from "./StateUrlLog.js";
import type { RunStore } from "./privacy/PrivateStore.js";

export type FinishContext = {
  goal: string;
  startedAt: number;
  store: RunStore;
  urls: StateUrlLog;
  clock: Pick<StepClock, "laps" | "phases">;
  /** The run did something no replay could repeat. */
  gap: { open: boolean };
  config: Pick<AgentConfig, "shortcuts">;
  logger: Logger;
};

const EMPTY_RUNGS: Record<DecidedBy, number> = { graph: 0, ranker: 0, llm: 0, vision: 0 };

/** Counts executed steps by the rung that decided them in this run. */
export function countByRung(outcome: Pick<RunOutcome, "transitions">): Record<DecidedBy, number> {
  const byRung = { ...EMPTY_RUNGS };
  for (const t of outcome.transitions) byRung[t.decidedBy] += 1;
  return byRung;
}

/**
 * Post-run bookkeeping that never fails the run: metrics (saved steps/time vs the learning run),
 * remembering what a model-driven successful run cost, and persisting URL shortcuts.
 */
export async function finishRun(outcome: RunOutcome, ctx: FinishContext): Promise<RunResult> {
  const durationMs = Math.round(performance.now() - ctx.startedAt);
  const byRung = countByRung(outcome);
  const learnedBefore = await guarded(ctx.logger, () => ctx.store.goalRun(ctx.goal));
  const modelDriven = outcome.steps > byRung.graph;
  let recorded = learnedBefore;
  if (outcome.success && (modelDriven || !learnedBefore)) {
    recorded = { steps: outcome.steps, durationMs };
    await guarded(ctx.logger, () =>
      ctx.store.recordGoalRun(ctx.goal, { steps: outcome.steps, durationMs }),
    );
  }
  await guarded(ctx.logger, () => updateRoutes(outcome, ctx));
  await guarded(ctx.logger, () => persistShortcuts(ctx));
  const metrics: RunMetrics = {
    steps: outcome.steps,
    replayedSteps: byRung.graph,
    recordedSteps: recorded?.steps ?? null,
    recordedDurationMs: recorded ? Math.round(recorded.durationMs) : null,
    durationMs,
    savedSteps: outcome.success && recorded ? Math.max(0, recorded.steps - outcome.steps) : 0,
    savedMs:
      outcome.success && recorded ? Math.max(0, Math.round(recorded.durationMs - durationMs)) : 0,
    llmCalls: outcome.llmCalls,
    byRung,
    stepMs: [...ctx.clock.laps],
    phaseMs: { ...ctx.clock.phases },
  };
  return { ...outcome, recoveries: outcome.recoveries ?? 0, metrics };
}

/**
 * What may be replayed next time: the steps of a run whose success nothing speaks against. A known
 * route this run had to depart from is dropped as soon as the goal was reached another way, one that
 * did not prove the goal at once.
 */
async function updateRoutes(outcome: RunOutcome, ctx: FinishContext): Promise<void> {
  for (const route of outcome.refuted ?? []) await ctx.store.forgetGoalRoute(ctx.goal, route);
  if (!outcome.success || !outcome.path) return;
  for (const route of outcome.outdated ?? []) await ctx.store.forgetGoalRoute(ctx.goal, route);
  if (outcome.doubtful || ctx.gap.open) return;
  const urlOf = (state: StateFingerprint) => ctx.urls.urlOf(state);
  const { evidence = [], goalState } = outcome;
  const route = goalRoute(outcome.path, { evidence, goalState, urlOf });
  if (route) await ctx.store.recordGoalRoute(ctx.goal, route);
}

/** Stores this run's state URLs and derives goto edges from every known state to every stable-URL state. */
async function persistShortcuts(ctx: FinishContext): Promise<void> {
  const { store, config } = ctx;
  if (!config.shortcuts.enabled) return;
  for (const entry of ctx.urls.entries()) await store.recordStateUrl(entry);
  const shortcuts = deriveShortcuts(store.loadGraph(), dropAmbiguousUrls(await store.stateUrls()), {
    gotoDurationMs: config.shortcuts.gotoDurationMs,
    successRate: config.shortcuts.successRate,
  });
  for (const edge of shortcuts) await store.upsertTransition(edge);
}

async function guarded<T>(logger: Logger, work: () => Promise<T>): Promise<T | undefined> {
  try {
    return await work();
  } catch (error) {
    logger.warn("run bookkeeping failed", { error: String(error) });
    return undefined;
  }
}
