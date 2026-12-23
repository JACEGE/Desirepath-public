import type { Scripter } from "@desirepath/core";
import { silentLogger } from "@desirepath/decision";
import { type LoopWiring, buildStepParts } from "../buildStepParts.js";
import { ScriptRunner } from "./ScriptRunner.js";
import { ScriptTurn } from "./ScriptTurn.js";
import { ValueMask } from "./ValueMask.js";

const LINE_MS = 3_000;

export function buildScriptTurn(args: LoopWiring & { scripter: Scripter }): ScriptTurn {
  const { page, config, deps, task, collect, scripter } = args;
  const { variables } = config;
  const { observer, actor, dataset } = buildStepParts(args, { hybrid: false });
  const mask = new ValueMask(variables);
  const shared = { page, mask, variables, task };
  return new ScriptTurn({
    ...shared,
    scripter,
    runner: new ScriptRunner({
      ...shared,
      observer,
      actor,
      dataset,
      gate: collect.gate,
      lineMs: LINE_MS,
    }),
    budget: collect.scripts,
    logger: deps.logger ?? silentLogger,
  });
}
