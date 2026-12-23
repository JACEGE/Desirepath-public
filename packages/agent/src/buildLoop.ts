import { silentLogger } from "@desirepath/decision";
import { buildPlanLoop } from "./buildPlanLoop.js";
import { buildStepLoop } from "./buildStepLoop.js";
import type { LoopWiring } from "./buildStepParts.js";
import { buildScriptTurn } from "./script/buildScriptTurn.js";
import { PlannedLoop } from "./PlannedLoop.js";
import type { StepLoop } from "./StepLoop.js";

/**
 * The model-driven loop for one attempt: planning with the cascade behind it when a planner and a
 * grounder are given, else the cascade alone.
 */
export function buildLoop(args: LoopWiring & { escalated: boolean }): Pick<StepLoop, "run"> {
  const { deps, config } = args;
  const { planner, grounder } = deps;
  if (!planner || !grounder) return buildStepLoop({ ...args, judge: deps.goalJudge });
  return new PlannedLoop({
    plan: buildPlanLoop({ ...args, planner, grounder }),
    cascade: buildStepLoop(args),
    script: deps.scripter && buildScriptTurn({ ...args, scripter: deps.scripter }),
    maxSteps: config.maxSteps,
    fallbackSteps: config.planFallbackSteps,
    logger: deps.logger ?? silentLogger,
  });
}
