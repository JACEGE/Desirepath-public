import type { Page } from "playwright";
import { silentLogger } from "@desirepath/decision";
import { RoutePlanner, type StateUrl, shortcutsIn } from "@desirepath/memory";
import type { AgentDeps } from "./AgentDeps.js";
import type { AgentConfig } from "./config.js";
import { buildPerceiver } from "./buildPerceiver.js";
import { replayProof } from "./done/replayProof.js";
import { EdgeRunner } from "./EdgeRunner.js";
import { PageWait } from "./PageWait.js";
import { Replayer } from "./Replayer.js";
import { StateObserver } from "./StateObserver.js";
import type { RunCollectors } from "./RunCollectors.js";
import { buildStepActor } from "./buildStepActor.js";
import { fitsTask } from "./steps/doubtfulStep.js";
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
  /** Where the pages of earlier runs are. */
  known: readonly StateUrl[];
}): Replayer {
  const { page, config, deps, store, collect } = args;
  const logger = deps.logger ?? silentLogger;
  const perceiver = buildPerceiver(config, deps);
  const graph = store.loadGraph();
  const places = config.shortcuts.enabled ? args.known : [];
  const maxQuietMs = Math.min(config.settle.maxQuietMs, REPLAY_MAX_QUIET_MS);
  const settling = { ...config, settle: { ...config.settle, maxQuietMs } };
  const actor = buildStepActor(page, settling, { logger, ...collect });
  const { mask, content, clock } = collect;
  const observer = new StateObserver(page, perceiver, {
    urls: collect.urls,
    pages: collect.pages,
    mask,
    clock,
  });
  const wait = new PageWait({ page, observer, content, mask });
  const { variables } = config;
  const { task } = args;
  const fits = fitsTask({ checker: deps.stepChecker, task, logger });
  const proves = replayProof({
    page,
    isDone: deps.isDone,
    config,
    task,
    pages: collect.pages,
    checker: deps.partChecker,
    logger,
  });
  return new Replayer({
    graph,
    planner: new RoutePlanner(graph, {}, shortcutsIn(graph, places, config.shortcuts)),
    store,
    observer,
    runner: new EdgeRunner({
      actor,
      variables,
      gate: collect.gate,
      fitsTask: (...asked) => clock.during("jev", fits(...asked)),
      wait,
      logger,
    }),
    proves: (...asked) => clock.during("proof", proves(...asked)),
    maxReplans: config.maxReplans,
    logger,
  });
}
