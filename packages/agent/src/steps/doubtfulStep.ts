import type { Action, Candidate, PlanStep, StepChecker, Transition } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import { shownPage } from "../planRequest.js";
import { RunHistory } from "../RunHistory.js";
import type { Observation } from "../StateObserver.js";

const MAX_ROW_SHOWN = 200;

export type DoubtfulStep = {
  action: Exclude<Action, { kind: "goto" | "back" | "wait" }>;
  candidate: Candidate;
  observation: Observation;
  done: readonly Transition[];
};

export type FitsTask = (step: DoubtfulStep, signal: AbortSignal) => Promise<boolean>;

function planned({ action, candidate }: DoubtfulStep): PlanStep {
  const { id, name, row } = candidate;
  return {
    candidateId: id,
    kind: action.kind,
    target: row ? `${name} (${row.text.slice(0, MAX_ROW_SHOWN)})` : name,
    ...(action.value === undefined ? {} : { variable: action.value.replaceAll("%", "") }),
    ...(action.literal === undefined ? {} : { text: action.literal }),
  };
}

export function fitsTask(parts: {
  checker: StepChecker | undefined;
  task: string;
  logger: Logger;
}): FitsTask {
  const { checker, task, logger } = parts;
  return async (step, signal) => {
    if (!checker) return false;
    const { observation, done } = step;
    const request = {
      task,
      page: shownPage(observation),
      candidates: observation.candidates,
      history: RunHistory.ofReplay(done).all(),
      steps: [planned(step)],
      next: true,
    };
    try {
      return (await checker.check(request, signal)).length === 0;
    } catch (error) {
      if (signal.aborted) throw error;
      logger.warn("checking a replayed step failed", { error: String(error) });
      return false;
    }
  };
}
