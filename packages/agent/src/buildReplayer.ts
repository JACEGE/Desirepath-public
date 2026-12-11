import type { Page } from "playwright";
import { silentLogger } from "@desirepath/decision";
import { DomPerceiver } from "@desirepath/perception";
import { RoutePlanner, type SqliteGraphStore } from "@desirepath/memory";
import type { AgentDeps } from "./AgentDeps.js";
import type { AgentConfig } from "./config.js";
import { EdgeRunner } from "./EdgeRunner.js";
import { Replayer } from "./Replayer.js";
import { StateObserver } from "./StateObserver.js";
import type { RunCollectors } from "./RunCollectors.js";
import { buildStepActor } from "./buildStepActor.js";

/** Wires rung 1 on a freshly loaded graph (so it sees edges learned by earlier runs). */
export function buildReplayer(args: {
  page: Page;
  config: AgentConfig;
  deps: AgentDeps;
  store: SqliteGraphStore;
  collect?: RunCollectors;
}): Replayer {
  const { page, config, deps, store, collect } = args;
  const logger = deps.logger ?? silentLogger;
  const perceiver = deps.perceiver ?? new DomPerceiver({ timeoutMs: config.timeouts.perceiveMs });
  const graph = store.loadGraph();
  const actor = buildStepActor(page, config, { logger, clock: collect?.clock });
  return new Replayer({
    graph,
    planner: new RoutePlanner(graph),
    store,
    observer: new StateObserver(page, perceiver, collect?.urls),
    runner: new EdgeRunner({ actor, variables: config.variables, confirm: deps.confirm, logger }),
    maxReplans: config.maxReplans,
    logger,
  });
}
