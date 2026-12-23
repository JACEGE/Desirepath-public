import { DecisionCascade, type GoalJudge, silentLogger } from "@desirepath/decision";
import { ActionResolver } from "./ActionResolver.js";
import { type LoopWiring, buildStepParts } from "./buildStepParts.js";
import { GoalChecker } from "./GoalChecker.js";
import { StepLoop } from "./StepLoop.js";

/** Wires the cascade loop's collaborators from config + injected dependencies. */
export function buildStepLoop(
  args: LoopWiring & {
    /** Recovery retry: use deps.recoveryRungs when configured and provided. */
    escalated?: boolean;
    /** Done-check after each step; absent behind a planner, whose next plan is the verdict. */
    judge?: GoalJudge;
  },
): StepLoop {
  const { page, config, deps, task, collect } = args;
  const logger = deps.logger ?? silentLogger;
  const source =
    args.escalated && config.recovery.escalate ? (deps.recoveryRungs ?? deps.rungs) : deps.rungs;
  const rungs = source.map((r) => ({
    ...r,
    threshold: r.threshold ?? (r.name === "graph" ? 1 : config.thresholds[r.name]),
  }));
  return new StepLoop({
    ...buildStepParts(args, { hybrid: true }),
    decision: new DecisionCascade({ rungs, logger }),
    resolver: new ActionResolver(deps.textFiller, config.variables),
    checker: new GoalChecker({ isDone: deps.isDone, judge: args.judge, page, logger }),
    logger,
    task,
    maxSteps: config.maxSteps,
    gate: collect.gate,
    decisionRecorder: deps.decisionRecorder,
  });
}
