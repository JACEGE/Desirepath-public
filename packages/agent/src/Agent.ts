import type { Page } from "playwright";
import { OperationAbortedError } from "@desirepath/core";
import { type Logger, silentLogger } from "@desirepath/decision";
import { RuleBasedGoalNormalizer, SqliteGraphStore } from "@desirepath/memory";
import type { AgentDeps } from "./AgentDeps.js";
import { type AgentConfig, type AgentConfigInput, parseAgentConfig } from "./config.js";
import type { RunOutcome, RunResult } from "./RunResult.js";
import { createCollectors } from "./RunCollectors.js";
import { finishRun } from "./finishRun.js";
import { buildReplayer } from "./buildReplayer.js";
import { buildStepLoop } from "./buildStepLoop.js";
import { buildPlanLoop } from "./buildPlanLoop.js";
import { buildRecovery } from "./buildRecovery.js";
import { RunOrchestrator } from "./RunOrchestrator.js";
import { withLimits } from "./abort.js";

export class Agent {
  private readonly config: AgentConfig;
  private readonly store: SqliteGraphStore;
  private readonly ownsStore: boolean;
  private readonly logger: Logger;

  constructor(
    private readonly page: Page,
    config: AgentConfigInput,
    private readonly deps: AgentDeps,
  ) {
    this.config = parseAgentConfig(config);
    this.logger = deps.logger ?? silentLogger;
    this.ownsStore = deps.store === undefined;
    this.store = deps.store ?? new SqliteGraphStore(this.config.dbPath);
  }

  /** Replays a known route first (no LLM); anything unknown is planned, else decided step by step. */
  run(goalText: string, options: { signal?: AbortSignal } = {}): Promise<RunResult> {
    return this.execute(goalText, options, { fallback: true });
  }

  /** Replay only: fails with a reason when no route (or no complete route) is known. */
  replay(goalText: string, options: { signal?: AbortSignal } = {}): Promise<RunResult> {
    return this.execute(goalText, options, { fallback: false });
  }

  private async execute(
    goalText: string,
    options: { signal?: AbortSignal },
    mode: { fallback: boolean },
  ): Promise<RunResult> {
    const startedAt = performance.now();
    const normalizer = this.deps.goalNormalizer ?? new RuleBasedGoalNormalizer();
    const goal = await normalizer.normalize(goalText);
    const limit = AbortSignal.timeout(this.config.timeouts.runMs);
    const signal = options.signal ? AbortSignal.any([limit, options.signal]) : limit;
    const { page, config, deps, store } = this;
    const collect = createCollectors({ confirm: deps.confirm, logger: this.logger });
    const { urls, clock, gate } = collect;
    const wiring = { page, config, deps, store, goal, task: goalText, collect };
    const { planner, grounder } = deps;
    const plan = planner && grounder ? buildPlanLoop({ ...wiring, planner, grounder }) : undefined;
    const orchestrator = new RunOrchestrator({
      logger: this.logger,
      replayer: buildReplayer({ page, config, deps, store, collect }),
      ...(plan ? { plan: (g, s, start) => plan.run(g, s, start) } : {}),
      loop: (g, s, start, attempt) =>
        buildStepLoop({ ...wiring, escalated: attempt > 0 }).run(g, s, start),
      maxSteps: config.maxSteps,
      recovery: buildRecovery({ page, config, deps, store, urls, gate }),
    });
    const finish = (outcome: RunOutcome) =>
      finishRun(outcome, { goal, startedAt, store, urls, clock, config, logger: this.logger });
    try {
      const outcome = await withLimits(
        orchestrator.run(goal, signal, mode),
        { signal, timeoutMs: this.config.timeouts.runMs },
        "run",
      );
      return await finish(
        outcome.success ? outcome : { ...outcome, reason: gate.explain(outcome.reason) },
      );
    } catch (error) {
      if (error instanceof OperationAbortedError) {
        this.logger.warn("run aborted", { reason: error.message });
        return await finish({
          success: false,
          steps: 0,
          llmCalls: 0,
          transitions: [],
          reason: error.message,
        });
      }
      throw error;
    }
  }

  close(): void {
    if (this.ownsStore) this.store.close();
  }
}
