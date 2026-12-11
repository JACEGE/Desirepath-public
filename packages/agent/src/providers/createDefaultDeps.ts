import { createAnthropic } from "@ai-sdk/anthropic";
import type { Ranker } from "@desirepath/core";
import {
  JevClient,
  JevRanker,
  LlmDecisionModel,
  LlmGoalJudge,
  LlmTextFiller,
  type Logger,
  RankerDecisionModel,
  silentLogger,
} from "@desirepath/decision";
import type { AgentDeps } from "../AgentDeps.js";
import { type ModelConfigInput, resolveModelConfig } from "./modelConfig.js";

/** Environment variables read by createDefaultDeps. */
export type ProviderEnv = Readonly<Record<string, string | undefined>>;

export type DefaultDepsOptions = {
  /** Usually process.env (call loadEnvFile() first to pick up the repo's .env). */
  env: ProviderEnv;
  models?: ModelConfigInput;
  /** Per-request timeout of the Jev ranker (default 3000 ms). */
  jevTimeoutMs?: number;
  /** Injectable for tests (Jev only; the Anthropic SDK uses the global fetch). */
  fetch?: typeof fetch;
  logger?: Logger;
};

/** Counters for the paid/remote calls the deps made (LLM calls are counted by the agent in RunMetrics). */
export type ProviderUsage = { jevCalls: number };

export type DefaultDeps = {
  /** Spread into AgentDeps: rungs, textFiller, goalJudge. */
  deps: Pick<AgentDeps, "rungs" | "textFiller" | "goalJudge">;
  usage: ProviderUsage;
  /** Names of the rungs that were configured, in order, e.g. ["ranker", "llm"]. */
  rungNames: string[];
};

export class MissingApiKeyError extends Error {
  constructor(readonly variable: string) {
    super(`${variable} is not set (checked the environment and the repo .env)`);
    this.name = "MissingApiKeyError";
  }
}

function countingRanker(inner: Ranker, usage: ProviderUsage): Ranker {
  return {
    score: (goal, candidates) => {
      usage.jevCalls += 1;
      return inner.score(goal, candidates);
    },
  };
}

/**
 * Real providers, in cascade order after the graph-replay pre-phase (which the Agent always runs):
 * 1. ranker: JevRanker via RankerDecisionModel, only when TYPESAFE_API_KEY is set;
 * 2. llm: Anthropic (default claude-haiku-5-5) via @ai-sdk/anthropic;
 * text filling and the goal judge use Anthropic as well. ANTHROPIC_API_KEY is required.
 * Key values are never logged or put in error messages.
 */
export function createDefaultDeps(options: DefaultDepsOptions): DefaultDeps {
  const { env } = options;
  const anthropicKey = env["ANTHROPIC_API_KEY"];
  if (!anthropicKey) throw new MissingApiKeyError("ANTHROPIC_API_KEY");
  const anthropic = createAnthropic({ apiKey: anthropicKey });
  const models = resolveModelConfig(env, options.models);
  const logger = options.logger ?? silentLogger;
  const usage: ProviderUsage = { jevCalls: 0 };
  const rungs: AgentDeps["rungs"][number][] = [];
  const typesafeKey = env["TYPESAFE_API_KEY"];
  if (typesafeKey) {
    const client = new JevClient({
      apiKey: typesafeKey,
      timeoutMs: options.jevTimeoutMs,
      fetch: options.fetch,
    });
    const ranker = countingRanker(new JevRanker({ client, logger }), usage);
    rungs.push({ name: "ranker", model: new RankerDecisionModel(ranker) });
  }
  rungs.push({ name: "llm", model: new LlmDecisionModel({ model: anthropic(models.decision) }) });
  return {
    deps: {
      rungs,
      textFiller: new LlmTextFiller({ model: anthropic(models.textFill) }),
      goalJudge: new LlmGoalJudge({ model: anthropic(models.goalJudge) }),
    },
    usage,
    rungNames: rungs.map((r) => r.name),
  };
}
