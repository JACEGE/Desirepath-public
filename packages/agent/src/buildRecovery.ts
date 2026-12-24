import type { Page } from "playwright";
import { silentLogger } from "@desirepath/decision";
import type { AgentDeps } from "./AgentDeps.js";
import type { AgentConfig } from "./config.js";
import { EdgeRunner } from "./EdgeRunner.js";
import { PageWait } from "./PageWait.js";
import { RecoveryNavigator } from "./RecoveryNavigator.js";
import { RecoveryPolicy } from "./RecoveryPolicy.js";
import { StateObserver } from "./StateObserver.js";
import type { RunCollectors } from "./RunCollectors.js";
import { buildPerceiver } from "./buildPerceiver.js";
import { buildStepActor } from "./buildStepActor.js";
import type { RunStore } from "./privacy/PrivateStore.js";

/** The per-run recovery policy, or undefined when recovery is off. Call at run start (captures the entry URL). */
export function buildRecovery(args: {
  page: Page;
  config: AgentConfig;
  deps: AgentDeps;
  store: RunStore;
  collect: Pick<RunCollectors, "urls" | "gate" | "mask" | "content" | "start" | "secrets">;
}): RecoveryPolicy | undefined {
  const { page, config, deps, store } = args;
  const { urls, gate, mask, content, start, secrets } = args.collect;
  const { enabled, maxAttempts } = config.recovery;
  if (!enabled || maxAttempts <= 0) return undefined;
  const logger = deps.logger ?? silentLogger;
  const actor = buildStepActor(page, config, { logger, mask, content, start, secrets });
  const observer = new StateObserver(page, buildPerceiver(config, deps), { urls, mask });
  const wait = new PageWait({ page, observer, content, mask });
  const navigator = new RecoveryNavigator({
    actor,
    observer,
    runner: new EdgeRunner({ actor, variables: config.variables, gate, wait, logger }),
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
