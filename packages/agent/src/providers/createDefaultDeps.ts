import { createAnthropic } from "@ai-sdk/anthropic";
import type { PartChecker, Ranker, StepChecker } from "@desirepath/core";
import {
  CascadeGrounder,
  JevClient,
  JevPartChecker,
  JevRanker,
  JevStepChecker,
  LlmDecisionModel,
  LlmPlanner,
  LlmScripter,
  LlmTextFiller,
  type Logger,
  RankerDecisionModel,
  silentLogger,
} from "@desirepath/decision";
import type { AgentDeps } from "../AgentDeps.js";
import { VisionSession, loadTextReader, withVisionRung } from "../vision/index.js";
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
  /** UI-DETR ONNX file override for rung 4 (default: $DESIREPATH_UIDETR_MODEL or the cache dir). */
  visionModelPath?: string;
  /** Read the text of visual candidates locally (PP-OCR, docs/decisions/009). Default true; a missing model only logs a warning. */
  ocr?: boolean;
  /** PP-OCR recognizer ONNX override (default: $DESIREPATH_OCR_MODEL or the cache dir). */
  ocrModelPath?: string;
};

/** Counters for the paid/remote calls the deps made (LLM calls are counted by the agent in RunMetrics). */
export type ProviderUsage = { jevCalls: number };

export type DefaultDeps = {
  /** Spread into AgentDeps. */
  deps: Pick<
    AgentDeps,
    | "planner"
    | "grounder"
    | "partChecker"
    | "stepChecker"
    | "scripter"
    | "rungs"
    | "recoveryRungs"
    | "textFiller"
    | "vision"
  >;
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
    score: (req) => {
      usage.jevCalls += 1;
      return inner.score(req);
    },
  };
}

/** Counts the requests of either checker. */
function countingChecker<Req, Res>(
  inner: { check: (req: Req, signal: AbortSignal) => Promise<Res> },
  usage: ProviderUsage,
) {
  return {
    check: (req: Req, signal: AbortSignal) => {
      usage.jevCalls += 1;
      return inner.check(req, signal);
    },
  };
}

/**
 * Real providers. After graph replay (which the Agent always runs) comes the plan phase: an
 * LlmPlanner with the decision model, and a CascadeGrounder that asks Jev when TYPESAFE_API_KEY is
 * set; Jev then also compares the planned steps with the task and checks a "done". When that is stuck on a step, an LlmScripter (same model) writes a short script for it, and
 * when that does not help either, the cascade rungs in this order:
 * 1. ranker: JevRanker via RankerDecisionModel, only when TYPESAFE_API_KEY is set;
 * 2. llm: Anthropic (default claude-haiku-5-5) via @ai-sdk/anthropic;
 * 3. vision (rung 4): set-of-marks with a multimodal Anthropic model (DESIREPATH_MODEL_VISION),
 *    always listed; it disables itself with a warning when the UI-DETR ONNX file is missing;
 * DESIREPATH_MODEL_RECOVERY adds `recoveryRungs` (same rungs, that model for llm + vision) for recovery retries;
 * text filling uses Anthropic as well. ANTHROPIC_API_KEY is required.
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
  let ranker: Ranker | undefined;
  let partChecker: PartChecker | undefined;
  let stepChecker: StepChecker | undefined;
  const typesafeKey = env["TYPESAFE_API_KEY"];
  if (typesafeKey) {
    const client = new JevClient({
      apiKey: typesafeKey,
      timeoutMs: options.jevTimeoutMs,
      fetch: options.fetch,
    });
    ranker = countingRanker(new JevRanker({ client, logger }), usage);
    partChecker = countingChecker(new JevPartChecker({ client }), usage);
    stepChecker = countingChecker(new JevStepChecker({ client }), usage);
    rungs.push({ name: "ranker", model: new RankerDecisionModel(ranker) });
  }
  const vision = new VisionSession({
    logger,
    modelPath: options.visionModelPath,
    reader:
      options.ocr === false
        ? undefined
        : () => loadTextReader({ logger, modelPath: options.ocrModelPath }),
  });
  const llmRungs = (decision: string, visionId: string) =>
    withVisionRung(
      [...rungs, { name: "llm", model: new LlmDecisionModel({ model: anthropic(decision) }) }],
      vision,
      new LlmDecisionModel({ model: anthropic(visionId), decidedBy: "vision" }),
    );
  const allRungs = llmRungs(models.decision, models.vision);
  const recoveryRungs = models.recovery ? llmRungs(models.recovery, models.recovery) : undefined;
  return {
    deps: {
      planner: new LlmPlanner({ model: anthropic(models.decision) }),
      grounder: new CascadeGrounder({ ranker, logger }),
      ...(partChecker ? { partChecker } : {}),
      ...(stepChecker ? { stepChecker } : {}),
      scripter: new LlmScripter({ model: anthropic(models.decision) }),
      rungs: allRungs,
      ...(recoveryRungs ? { recoveryRungs } : {}),
      vision,
      textFiller: new LlmTextFiller({ model: anthropic(models.textFill) }),
    },
    usage,
    rungNames: allRungs.map((r) => r.name),
  };
}
