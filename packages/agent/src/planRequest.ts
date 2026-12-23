import type { Candidate, HistoryEntry, PageEvidence, PlanRequest } from "@desirepath/core";
import type { Observation } from "./StateObserver.js";

/** Observations from perceivers without page evidence still tell the planner where it is. */
export function shownPage(observation: Observation): PageEvidence {
  return observation.page ?? { url: observation.url, title: "", text: "", digest: "" };
}

/** Holds the real page texts: what leaves the machine is masked around the planner (privateDeps). */
export function planRequest(args: {
  task: string;
  observation: Observation;
  candidates: readonly Candidate[];
  variables: Readonly<Record<string, string>>;
  history: readonly HistoryEntry[];
}): PlanRequest {
  const { task, candidates, history } = args;
  return {
    task,
    page: shownPage(args.observation),
    candidates,
    variableNames: Object.keys(args.variables),
    history,
  };
}
