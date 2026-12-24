import type { Planner, StepGrounder } from "@desirepath/core";
import { silentLogger } from "@desirepath/decision";
import { type LoopWiring, buildStepParts } from "./buildStepParts.js";
import { GoalChecker } from "./GoalChecker.js";
import { ClaimCheck } from "./done/ClaimCheck.js";
import { maskDeep } from "./privacy/maskDeep.js";
import { placeholderMask } from "./privacy/privateDeps.js";
import { planRequest } from "./planRequest.js";
import { planCandidates } from "./planTarget.js";
import { PlanLoop } from "./PlanLoop.js";
import type { PlanLoopParts } from "./PlanRun.js";
import { PlanStepLocator } from "./PlanStepLocator.js";
import { PlanStepRunner } from "./PlanStepRunner.js";
import { FinalCheck } from "./steps/FinalCheck.js";
import { StepWatch } from "./steps/StepWatch.js";

/** Wires the plan phase from config + injected dependencies. */
export function buildPlanLoop(
  args: LoopWiring & { planner: Planner; grounder: StepGrounder },
): PlanLoop {
  const { page, config, deps, task, collect } = args;
  const logger = deps.logger ?? silentLogger;
  // DOM candidates only: what needs the detector is the cascade's (vision) business.
  const { observer, actor, trace, dataset, wait } = buildStepParts(args, { hybrid: false });
  const { gate, contradictions } = collect;
  const { denials } = gate;
  // Recovery may have left the page they were about; the parts are checked again before a final step.
  contradictions.steps = [];
  const runner = new PlanStepRunner({
    observer,
    actor,
    dataset,
    trace,
    task,
    locator: new PlanStepLocator({ observer, grounder: args.grounder, denials, task, logger }),
    gate,
    wait,
    variables: config.variables,
  });
  const request: PlanLoopParts["request"] = (observation, history) =>
    planRequest({
      task,
      observation,
      candidates: planCandidates(observation, denials),
      variables: config.variables,
      history,
    });
  const mask = placeholderMask(config.variables);
  return new PlanLoop({
    planner: args.planner,
    runner,
    observer,
    checker: new GoalChecker({ isDone: deps.isDone, page, logger }),
    hasIsDone: deps.isDone !== undefined,
    trace,
    dataset,
    logger,
    task,
    denials,
    request,
    newClaim: () =>
      new ClaimCheck({
        task: mask.text(task),
        pages: collect.pages,
        request: (observation, history) => maskDeep(mask, request(observation, history)),
        checker: deps.partChecker,
        contradictions,
        logger,
      }),
    watch: new StepWatch({ checker: deps.stepChecker, request, contradictions, logger }),
    final: new FinalCheck({ contradictions, logger }),
    maxSteps: config.maxSteps,
  });
}
