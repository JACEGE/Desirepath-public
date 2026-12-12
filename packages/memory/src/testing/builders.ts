import {
  FINGERPRINT_VERSION,
  type Action,
  type Candidate,
  type StateFingerprint,
  type Transition,
} from "@desirepath/core";

export function fp(name: string, origin = "http://shop.test"): StateFingerprint {
  return { version: FINGERPRINT_VERSION, origin, hash: name };
}

export function click(name: string): Action {
  return {
    kind: "click",
    target: { role: "link", name, locator: `getByRole('link',{name:'${name}'})` },
  };
}

export type EdgeOpts = Partial<
  Pick<Transition, "sideEffect" | "requires" | "goal" | "action" | "decidedBy">
> & { ms?: number; rate?: number; hits?: number };

export function edge(from: string, to: string, o: EdgeOpts = {}): Transition {
  return {
    from: fp(from),
    to: fp(to),
    goal: o.goal ?? "test",
    action: o.action ?? click(`${from}->${to}`),
    sideEffect: o.sideEffect ?? false,
    requires: o.requires ?? false,
    cost: { medianDurationMs: o.ms ?? 100, successRate: o.rate ?? 1 },
    stats: { hits: o.hits ?? 1, failures: 0, lastSeen: "2026-12-11T00:00:00.000Z" },
    decidedBy: o.decidedBy ?? "llm",
  };
}

export function cand(
  role: string,
  name: string,
  actions: Candidate["actions"] = ["click"],
  id = name,
): Candidate {
  return {
    id,
    role,
    name,
    actions,
    box: { x: 0, y: 0, w: 10, h: 10 },
    source: "dom",
    locator: `getByRole('${role}',{name:'${name}'})`,
  };
}
