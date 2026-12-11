import { type Candidate, type DecisionRequest, toGoal } from "@desirepath/core";

export function candidate(id: string, role: string, name: string, actions: Candidate["actions"]) {
  return {
    id,
    role,
    name,
    actions,
    box: { x: 0, y: 0, w: 10, h: 10 },
    source: "dom" as const,
    locator: `role=${role}[name=${JSON.stringify(name)}s]`,
  };
}

export function request(candidates: Candidate[], goal = "log in"): DecisionRequest {
  return { goal: toGoal(goal), state: { version: 1, origin: "http://x", hash: "h" }, candidates };
}
