import { describe, expect, it } from "vitest";
import type { Candidate, StepCheckRequest, StepChecker, Transition } from "@desirepath/core";
import { silentLogger } from "@desirepath/decision";
import { EdgeRunner } from "./EdgeRunner.js";
import type { ExecStep } from "./Executor.js";
import type { Observation } from "./StateObserver.js";
import { fitsTask } from "./steps/doubtfulStep.js";

const signal = new AbortController().signal;
const email: Candidate = {
  id: "c1",
  role: "textbox",
  name: "Email",
  actions: ["fill"],
  box: { x: 0, y: 0, w: 1, h: 1 },
  source: "dom",
  locator: "f",
};
const on = (pathHash: string, row?: string): Observation => ({
  candidates: [row === undefined ? email : { ...email, row: { text: row, nth: 0 } }],
  state: { version: 2, origin: "http://x", hash: "s" },
  url: "http://x/",
  pathHash,
});
const typing = (pathHash?: string): Transition => ({
  from: on("").state,
  to: on("").state,
  goal: "sign up",
  action: {
    kind: "fill",
    target: { role: "textbox", name: "Email", locator: "f" },
    value: "%email%",
    pathHash,
  },
  sideEffect: true,
  requires: false,
  cost: { medianDurationMs: 5, successRate: 1 },
  stats: { hits: 1, failures: 0, lastSeen: "2026-01-01" },
  decidedBy: "llm",
});

function runner(checker?: StepChecker) {
  const typed: ExecStep[] = [];
  const edges = new EdgeRunner({
    actor: {
      act: async ({ exec }) => {
        typed.push(exec);
        return { ok: true, durationMs: 1, sideEffect: true };
      },
      answer: async () => "none",
    },
    variables: { email: "ada@example.com" },
    fitsTask: fitsTask({ checker, task: "Sign up", logger: silentLogger }),
    wait: { until: () => Promise.reject(new Error("nothing waits here")) },
    logger: silentLogger,
  });
  const run = async (learnedOn: string | undefined, now: string, row?: string) => {
    const step = { edge: typing(learnedOn), observation: on(now, row), done: [] };
    return (await edges.run(step, signal)).kind;
  };
  return { run, typed };
}

function agreeing() {
  const requests: StepCheckRequest[] = [];
  const checker: StepChecker = {
    check: async (req) => {
      requests.push(req);
      return [];
    },
  };
  return { checker, requests };
}

describe("the path a step was learned on", () => {
  it("is compared at the first step that has one, not at later ones", async () => {
    const { run, typed } = runner();
    expect(await run(undefined, "start")).toBe("done");
    expect(await run("form", "form")).toBe("done");
    expect(await run("checkout-1f3a", "checkout-9c2e")).toBe("done");
    expect(typed).toHaveLength(3);
  });

  it("leaves a step in doubt when the page has another one", async () => {
    const { run, typed } = runner();
    expect(await run("item-12", "item-34")).toBe("unresolvable");
    expect(typed).toEqual([]);
  });

  it("asks about the step by the name of its variable, and goes on when it fits", async () => {
    const { checker, requests } = agreeing();
    const { run, typed } = runner(checker);
    expect(await run("item-12", "item-34")).toBe("done");
    expect(await run("item-12", "item-56")).toBe("done");
    expect(typed).toHaveLength(2);
    expect(requests.map((req) => req.steps)).toEqual([
      [{ candidateId: "c1", kind: "fill", target: "Email", variable: "email" }],
    ]);
  });

  it("asks with the beginning of a long row", async () => {
    const { checker, requests } = agreeing();
    await runner(checker).run("item-12", "item-34", `Ben ${"very ".repeat(100)}late`);
    const shown = `Ben ${"very ".repeat(100)}`.slice(0, 200);
    expect(requests[0]?.steps[0]?.target).toBe(`Email (${shown})`);
  });
});
