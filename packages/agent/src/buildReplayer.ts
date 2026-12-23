import type { Page } from "playwright";
import { silentLogger } from "@desirepath/decision";
import { RoutePlanner } from "@desirepath/memory";
import type { AgentDeps } from "./AgentDeps.js";
import type { AgentConfig } from "./config.js";
import { buildPerceiver } from "./buildPerceiver.js";
import { replayProof } from "./done/replayProof.js";
import { EdgeRunner } from "./EdgeRunner.js";
import { Replayer } from "./Replayer.js";
import { StateObserver } from "./StateObserver.js";
import type { RunCollectors } from "./RunCollectors.js";
import { buildStepActor } from "./buildStepActor.js";
import type { RunStore } from "./privacy/PrivateStore.js";

/**
 * A running animation can keep the DOM busy long after a step is through. Replay knows what it is
 * waiting for (see `arrive`), so it does not sit that out.
 */
const REPLAY_MAX_QUIET_MS = 200;

/** Wires rung 1 on a freshly loaded graph (so it sees edges learned by earlier runs). */
export function buildReplayer(args: {
  page: Page;
  config: AgentConfig;
  deps: AgentDeps;
  store: RunStore;
  collect: RunCollectors;
  /** The goal as the user wrote it. */
  task: string;
}): Replayer {
  const { page, config, deps, store, collect } = args;
  const logger = deps.logger ?? silentLogger;
  const perceiver = buildPerceiver(config, deps);
  const graph = store.loadGraph();
  const maxQuietMs = Math.min(config.settle.maxQuietMs, REPLAY_MAX_QUIET_MS);
  const settling = { ...config, settle: { ...config.settle, maxQuietMs } };
  const actor = buildStepActor(page, settling, { logger, ...collect });
  return new Replayer({
    graph,
    planner: new RoutePlanner(graph),
    store,
    observer: new StateObserver(page, perceiver, {
      urls: collect.urls,
      pages: collect.pages,
      mask: collect.mask,
    }),
    runner: new EdgeRunner({ actor, variables: config.variables, gate: collect.gate, logger }),
    proves: replayProof({
      page,
      isDone: deps.isDone,
      config,
      task: args.task,
      pages: collect.pages,
    }),
    maxReplans: config.maxReplans,
    logger,
  });
}
