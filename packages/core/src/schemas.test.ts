import { describe, expect, it } from "vitest";
import {
  ActionSchema,
  CandidateSchema,
  DecisionRecordSchema,
  NoRouteError,
  RouteSchema,
  StateFingerprintSchema,
  TransitionSchema,
  actionKey,
  toGoal,
  transitionKey,
  type Transition,
} from "./index.js";

const fp = (hash: string) => ({ version: 1 as const, origin: "https://a.test", hash });
const target = { role: "button", name: "Login", locator: "getByRole('button',{name:'Login'})" };
const candidate = {
  id: "c1",
  role: "button",
  name: "Login",
  actions: ["click"],
  box: { x: 0, y: 0, w: 10, h: 10 },
  source: "dom",
  locator: target.locator,
};
const transition: Transition = {
  from: fp("a"),
  goal: "log in",
  action: { kind: "fill", target, value: "%email%" },
  to: fp("b"),
  sideEffect: false,
  requires: false,
  cost: { medianDurationMs: 100, successRate: 1 },
  stats: { hits: 1, failures: 0, lastSeen: "2026-12-11T00:00:00Z" },
  decidedBy: "llm",
};

describe("schemas", () => {
  it("parses a valid candidate and rejects bad ones", () => {
    expect(CandidateSchema.parse(candidate).id).toBe("c1");
    expect(CandidateSchema.safeParse({ ...candidate, actions: [] }).success).toBe(false);
    expect(CandidateSchema.safeParse({ ...candidate, source: "x" }).success).toBe(false);
  });

  it("validates fingerprints", () => {
    expect(StateFingerprintSchema.safeParse(fp("h")).success).toBe(true);
    expect(StateFingerprintSchema.safeParse({ ...fp("h"), version: 3 }).success).toBe(false);
  });

  it("parses action variants", () => {
    expect(ActionSchema.safeParse({ kind: "goto", url: "https://a.test" }).success).toBe(true);
    expect(ActionSchema.safeParse({ kind: "back" }).success).toBe(true);
    expect(ActionSchema.safeParse({ kind: "click", target }).success).toBe(true);
    expect(ActionSchema.safeParse({ kind: "click" }).success).toBe(false);
    expect(ActionSchema.safeParse({ kind: "hover", target }).success).toBe(false);
  });

  it("parses transitions and routes", () => {
    expect(TransitionSchema.parse(transition)).toEqual(transition);
    expect(TransitionSchema.safeParse({ ...transition, decidedBy: "magic" }).success).toBe(false);
    expect(
      TransitionSchema.safeParse({ ...transition, cost: { medianDurationMs: 1, successRate: 2 } })
        .success,
    ).toBe(false);
    const route = { from: fp("a"), to: fp("b"), steps: [transition], expectedCostMs: 5 };
    expect(RouteSchema.parse(route).steps).toHaveLength(1);
  });

  it("validates decision records", () => {
    const rec = {
      state: fp("a"),
      goal: "log in",
      candidates: [candidate],
      chosenId: "c1",
      decidedBy: "llm",
      confidence: 0.9,
    };
    expect(DecisionRecordSchema.safeParse(rec).success).toBe(true);
    expect(DecisionRecordSchema.safeParse({ ...rec, decidedBy: "graph" }).success).toBe(false);
    expect(DecisionRecordSchema.safeParse({ ...rec, confidence: 1.5 }).success).toBe(false);
  });

  it("keeps what a row says out of decision records", () => {
    const inRow = { ...candidate, row: { text: "Ben, 38 hours", nth: 0 }, rowHash: { read: "a1" } };
    expect(CandidateSchema.parse(inRow)).toEqual(inRow);
    const rec = {
      state: fp("a"),
      goal: "approve",
      candidates: [inRow],
      chosenId: "c1",
      decidedBy: "llm",
      confidence: 0.9,
    };
    expect(DecisionRecordSchema.parse(rec).candidates).toEqual([candidate]);
  });

  it("normalizes goals", () => {
    expect(toGoal("  Log   IN ")).toBe("log in");
    expect(() => toGoal("   ")).toThrow();
  });
});

describe("transitionKey", () => {
  it("is stable and ignores values, goal, and stats", () => {
    const other: Transition = {
      ...transition,
      goal: "other",
      action: { kind: "fill", target, value: "%password%" },
      stats: { hits: 9, failures: 3, lastSeen: "x" },
    };
    expect(transitionKey(transition)).toBe(transitionKey(other));
    expect(transitionKey(transition)).toBe(transitionKey(structuredClone(transition)));
  });

  it("differs by from-state and action", () => {
    const base = transitionKey(transition);
    expect(transitionKey({ ...transition, from: fp("z") })).not.toBe(base);
    expect(transitionKey({ ...transition, action: { kind: "back" } })).not.toBe(base);
    expect(actionKey({ kind: "goto", url: "u" })).not.toBe(actionKey({ kind: "back" }));
  });
});

describe("errors", () => {
  it("carries code and name", () => {
    const e = new NoRouteError(fp("a"), "x");
    expect(e.code).toBe("NO_ROUTE");
    expect(e.name).toBe("NoRouteError");
    expect(e).toBeInstanceOf(Error);
  });
});

describe("actionKey", () => {
  const target = { role: "textbox", name: "Todo", locator: "#new" };

  it("tells literals apart and keeps the key of actions without one", () => {
    const plain = actionKey({ kind: "fill", target });
    expect(plain).toBe(JSON.stringify(["fill", "textbox", "Todo", "#new"]));
    const milk = actionKey({ kind: "fill", target, literal: "buy milk" });
    expect(milk).not.toBe(plain);
    expect(actionKey({ kind: "fill", target, literal: "walk the dog" })).not.toBe(milk);
  });

  it("tells rows and paths apart and keeps the key of actions without them", () => {
    const plain = actionKey({ kind: "click", target });
    expect(plain).toBe(JSON.stringify(["click", "textbox", "Todo", "#new"]));
    const inRow = (read: string) => ({ ...target, rowHash: { read, unnumbered: "same" } });
    const keys = [
      plain,
      actionKey({ kind: "click", target: inRow("ben") }),
      actionKey({ kind: "click", target: inRow("carla") }),
      actionKey({ kind: "click", target, pathHash: "ben" }),
      actionKey({ kind: "click", target: inRow("ben"), pathHash: "ben" }),
      actionKey({ kind: "click", target: { ...target, rowHash: {} } }),
    ];
    expect(new Set(keys).size).toBe(keys.length);
  });
});
