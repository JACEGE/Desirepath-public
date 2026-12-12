import type { Page } from "playwright";
import { silentLogger } from "@desirepath/decision";
import type { SqliteGraphStore } from "@desirepath/memory";
import type { AgentDeps } from "./AgentDeps.js";
import type { AgentConfig } from "./config.js";
import { EdgeRunner } from "./EdgeRunner.js";
import { RecoveryNavigator } from "./RecoveryNavigator.js";
import { RecoveryPolicy } from "./RecoveryPolicy.js";
import { StateObserver } from "./StateObserver.js";
import type { ClickGate } from "./ClickGate.js";
import type { StateUrlLog } from "./StateUrlLog.js";
import { buildPerceiver } from "./buildPerceiver.js";
import { buildStepActor } from "./buildStepActor.js";

/** The per-run recovery policy, or undefined when recovery is off. Call at run start (captures the entry URL). */
export function buildRecovery(args: {
  page: Page;
  config: AgentConfig;
  deps: AgentDeps;
  store: SqliteGraphStore;
  urls: StateUrlLog;
  gate: ClickGate;
}): RecoveryPolicy | undefined {
  const { page, config, deps, store, urls, gate } = args;
  const { enabled, maxAttempts } = config.recovery;
  if (!enabled || maxAttempts <= 0) return undefined;
  const logger = deps.logger ?? silentLogger;
  const actor = buildStepActor(page, config, { logger });
  const navigator = new RecoveryNavigator({
    actor,
    observer: new StateObserver(page, buildPerceiver(config, deps), { urls }),
    runner: new EdgeRunner({ actor, variables: config.variables, gate, logger }),
    store,
  });
  return new RecoveryPolicy({
    maxAttempts,
    maxSteps: config.maxSteps,
    entryUrl: page.url(),
    urls,
    navigator,
    store,
    logger,
  });
}
