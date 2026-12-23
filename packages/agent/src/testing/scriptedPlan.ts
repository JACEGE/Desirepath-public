import type {
  Grounding,
  PlanRequest,
  PlanResult,
  PlanStep,
  Planner,
  StepGrounder,
  GroundRequest,
} from "@desirepath/core";

/** A planned step written by name; the id is looked up in the request (null = not on this page). */
export type Wanted = Omit<PlanStep, "candidateId">;

export type Turn = readonly Wanted[] | "done";

/** One scripted answer per planner call; the last one repeats. */
export function scriptedPlanner(turns: readonly Turn[]): Planner & { requests: PlanRequest[] } {
  const requests: PlanRequest[] = [];
  return {
    requests,
    async plan(req): Promise<PlanResult> {
      requests.push(req);
      const turn = turns[Math.min(requests.length, turns.length) - 1] ?? [];
      if (turn === "done") return { done: true, steps: [], reason: "scripted" };
      const steps = turn.map((step) => ({
        ...step,
        candidateId: req.candidates.find((c) => c.name === step.target)?.id ?? null,
      }));
      return { done: false, steps, reason: "scripted" };
    },
  };
}

/** Like the real grounder without a model: the given id, else the only element of that name. */
export function nameGrounder(): StepGrounder & { requests: GroundRequest[] } {
  const requests: GroundRequest[] = [];
  return {
    requests,
    async ground(req): Promise<Grounding | null> {
      requests.push(req);
      const { candidateId, target } = req.step;
      const planned = req.candidates.find((c) => c.id === candidateId);
      if (planned) return { candidateId: planned.id, confidence: 1, decidedBy: "llm" };
      const named = req.candidates.filter((c) => c.name === target);
      const only = named.length === 1 ? named[0] : undefined;
      return only ? { candidateId: only.id, confidence: 1, decidedBy: "ranker" } : null;
    },
  };
}
