import { randomUUID } from "node:crypto";
import type { Page } from "playwright";
import { DecisionCascade, silentLogger } from "@desirepath/decision";
import type { SqliteGraphStore } from "@desirepath/memory";
import { ActionResolver } from "./ActionResolver.js";
import type { AgentDeps } from "./AgentDeps.js";
import type { AgentConfig } from "./config.js";
import { buildPerceiver } from "./buildPerceiver.js";
import { DatasetRecorder } from "./DatasetRecorder.js";
import { GoalChecker } from "./GoalChecker.js";
import { StateObserver } from "./StateObserver.js";
import type { RunCollectors } from "./RunCollectors.js";
import { buildStepActor } from "./buildStepActor.js";
import { StepLoop } from "./StepLoop.js";
import { TraceRecorder } from "./TraceRecorder.js";

/** Wires the loop's collaborators from config + injected dependencies. */
export function buildStepLoop(args: {
  page: Page;
  config: AgentConfig;
  deps: AgentDeps;
  store: SqliteGraphStore;
  goal: string;
  collect?: RunCollectors;
  /** Recovery retry: use deps.recoveryRungs when configured and provided. */
  escalated?: boolean;
}): StepLoop {
  const { page, config, deps, store, goal, collect } = args;
  const logger = deps.logger ?? silentLogger;
  const perceiver = buildPerceiver(config, deps);
  const source =
    args.escalated && config.recovery.escalate ? (deps.recoveryRungs ?? deps.rungs) : deps.rungs;
  const rungs = source.map((r) => ({
    ...r,
    threshold: r.threshold ?? (r.name === "graph" ? 1 : config.thresholds[r.name]),
  }));
  return new StepLoop({
    observer: new StateObserver(page, perceiver, { urls: collect?.urls, hybrid: true }),
    decision: new DecisionCascade({ rungs, logger }),
    resolver: new ActionResolver(deps.textFiller, config.variables),
    actor: buildStepActor(page, config, { logger, clock: collect?.clock }),
    checker: new GoalChecker({ isDone: deps.isDone, judge: deps.goalJudge, page, logger }),
    trace: new TraceRecorder({ store, goal, logger }),
    dataset: new DatasetRecorder(page, {
      enabled: config.collectVisionData,
      dir: config.datasetDir,
      runId: config.runId ?? randomUUID(),
      logger,
    }),
    logger,
    maxSteps: config.maxSteps,
    confirm: deps.confirm,
    decisionRecorder: deps.decisionRecorder,
  });
}
