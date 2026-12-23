import type { Page } from "playwright";
import { silentLogger } from "@desirepath/decision";
import { RoutePlanner } from "@desirepath/memory";
import type { AgentDeps } from "./AgentDeps.js";
import type { AgentConfig } from "./config.js";
import { buildPerceiver } from "./buildPerceiver.js";
import { EdgeRunner } from "./EdgeRunner.js";
import { Replayer } from "./Replayer.js";
import { StateObserver } from "./StateObserver.js";
import type { RunCollectors } from "./RunCollectors.js";
import { buildStepActor } from "./buildStepActor.js";
import type { RunStore } from "./privacy/PrivateStore.js";

/** Wires rung 1 on a freshly loaded graph (so it sees edges learned by earlier runs). */
export function buildReplayer(args: {
  page: Page;
  config: AgentConfig;
  deps: AgentDeps;
  store: RunStore;
  collect: RunCollectors;
}): Replayer {
  const { page, config, deps, store, collect } = args;
  const logger = deps.logger ?? silentLogger;
  const perceiver = buildPerceiver(config, deps);
  const graph = store.loadGraph();
  const actor = buildStepActor(page, config, { logger, clock: collect.clock });
  return new Replayer({
    graph,
    planner: new RoutePlanner(graph),
    store,
    observer: new StateObserver(page, perceiver, { urls: collect.urls }),
    runner: new EdgeRunner({ actor, variables: config.variables, gate: collect.gate, logger }),
    maxReplans: config.maxReplans,
    logger,
  });
}
