import { randomUUID } from "node:crypto";
import type { Page } from "playwright";
import { silentLogger } from "@desirepath/decision";
import type { AgentDeps } from "./AgentDeps.js";
import type { AgentConfig } from "./config.js";
import { buildPerceiver } from "./buildPerceiver.js";
import { buildStepActor } from "./buildStepActor.js";
import { DatasetRecorder } from "./DatasetRecorder.js";
import type { RunCollectors } from "./RunCollectors.js";
import { PageWait } from "./PageWait.js";
import { StateObserver } from "./StateObserver.js";
import { TraceRecorder } from "./TraceRecorder.js";
import { placeholderMask } from "./privacy/privateDeps.js";
import type { RunStore } from "./privacy/PrivateStore.js";

/** What both model-driven loops (plan phase and cascade) are wired from. */
export type LoopWiring = {
  page: Page;
  config: AgentConfig;
  deps: AgentDeps;
  store: RunStore;
  goal: string;
  /** The goal text as the user wrote it. */
  task: string;
  collect: RunCollectors;
};

/** The observe / act / record collaborators of one loop. */
export function buildStepParts(args: LoopWiring, options: { hybrid: boolean }) {
  const { page, config, deps, store, collect } = args;
  const { mask } = collect;
  const logger = deps.logger ?? silentLogger;
  const perceiver = buildPerceiver(config, deps);
  const observer = new StateObserver(page, perceiver, {
    urls: collect.urls,
    pages: collect.pages,
    hybrid: options.hybrid,
    mask,
    clock: collect.clock,
  });
  return {
    observer,
    wait: new PageWait({ page, observer, content: collect.content, mask }),
    actor: buildStepActor(page, config, { logger, ...collect }),
    trace: new TraceRecorder({ store, logger, gap: collect.gap }),
    dataset: new DatasetRecorder(page, {
      enabled: config.collectVisionData,
      dir: config.datasetDir,
      runId: config.runId ?? randomUUID(),
      logger,
      mask: placeholderMask(config.variables),
    }),
  };
}
