import type { Page } from "playwright";
import { OperationAbortedError } from "@desirepath/core";
import { RuleBasedGoalNormalizer, SqliteGraphStore } from "@desirepath/memory";
import type { AgentDeps } from "./AgentDeps.js";
import { type AgentConfig, type AgentConfigInput, parseAgentConfig } from "./config.js";
import type { RunOutcome, RunResult } from "./RunResult.js";
import { beginRun, createCollectors, endRun } from "./RunCollectors.js";
import { finishRun } from "./finishRun.js";
import { buildReplayer } from "./buildReplayer.js";
import { buildLoop } from "./buildLoop.js";
import { buildRecovery } from "./buildRecovery.js";
import { RunOrchestrator } from "./RunOrchestrator.js";
import { withLimits } from "./abort.js";
import { HumanCheckError } from "./humanCheck.js";
import { Privacy } from "./privacy/Privacy.js";

export class Agent {
  private readonly config: AgentConfig;
  private readonly store: SqliteGraphStore;
  private readonly ownsStore: boolean;
  private readonly privacy: Privacy;

  constructor(
    private readonly page: Page,
    config: AgentConfigInput,
    private readonly deps: AgentDeps,
  ) {
    this.config = parseAgentConfig(config);
    this.privacy = new Privacy(this.config.variables, deps.logger);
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
    const goal = await normalizer.normalize(this.privacy.goal(goalText));
    const limit = AbortSignal.timeout(this.config.timeouts.runMs);
    const signal = options.signal ? AbortSignal.any([limit, options.signal]) : limit;
    const { page, config, privacy } = this;
    const { logger } = privacy;
    const deps = privacy.deps(this.deps);
    const store = privacy.store(this.store);
    const { variables } = config;
    const known = await store.stateUrls();
    const collect = createCollectors({ page, confirm: deps.confirm, logger, variables });
    const { urls, clock, gap } = collect;
    const wiring = { page, config, deps, store, goal, task: goalText, collect };
    const orchestrator = new RunOrchestrator({
      logger,
      replayer: buildReplayer({ page, config, deps, store, collect, task: goalText, known }),
      loop: (g, s, start, attempt) =>
        buildLoop({ ...wiring, escalated: attempt > 0 }).run(g, s, start),
      recovery: buildRecovery({ page, config, deps, store, collect }),
    });
    const finish = (outcome: RunOutcome) =>
      finishRun(outcome, { goal, startedAt, store, urls, clock, gap, config, logger }).then(
        (result) => privacy.outcome(result),
      );
    try {
      const outcome = await withLimits(
        beginRun(collect, page, { signal, timeoutMs: this.config.timeouts.settleMs }).then(() =>
          orchestrator.run(goal, signal, mode),
        ),
        { signal, timeoutMs: this.config.timeouts.runMs },
        "run",
      );
      return await finish(
        outcome.success ? outcome : { ...outcome, reason: collect.gate.explain(outcome.reason) },
      );
    } catch (error) {
      if (error instanceof OperationAbortedError) {
        logger.warn("run aborted", { reason: error.message });
        return await finish({
          success: false,
          steps: 0,
          llmCalls: 0,
          transitions: [],
          reason: error.message,
          ...(error instanceof HumanCheckError ? { humanCheck: true as const } : {}),
        });
      }
      throw privacy.error(error);
    } finally {
      await endRun(collect);
    }
  }

  close(): void {
    if (this.ownsStore) this.store.close();
  }
}
