import type {
  DoneProof,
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

/** "done" takes the whole task for one part and names every step that worked as its proof. */
export type Turn =
  | readonly Wanted[]
  | "done"
  | { proof: DoneProof[] }
  | { complete: readonly Wanted[] };

/** One scripted answer per planner call; the last one repeats. */
export function scriptedPlanner(turns: readonly Turn[]): Planner & { requests: PlanRequest[] } {
  const requests: PlanRequest[] = [];
  return {
    requests,
    async plan(req): Promise<PlanResult> {
      requests.push(req);
      const turn = turns[Math.min(requests.length, turns.length) - 1] ?? [];
      if (turn === "done" || "proof" in turn) {
        const proof =
          turn === "done" ? [{ part: req.task, shownBy: workedSteps(req) }] : turn.proof;
        return { done: true, proof, steps: [], reason: "scripted" };
      }
      const complete = "complete" in turn;
      const steps = (complete ? turn.complete : turn).map((step) => ({
        ...step,
        candidateId: req.candidates.find((c) => c.name === step.target)?.id ?? null,
      }));
      return { done: false, steps, complete, reason: "scripted" };
    },
  };
}

function workedSteps({ history }: PlanRequest): string {
  const numbers = history.flatMap((e, i) => (e.outcome === "state changed" ? [i + 1] : []));
  return `steps ${numbers.join(", ")}`;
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
