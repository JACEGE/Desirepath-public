import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import { type Harness, scriptedDeps, startHarness } from "./testing/harness.js";
import { type Turn, type Wanted, nameGrounder, scriptedPlanner } from "./testing/scriptedPlan.js";
import { throwingDeps } from "./testing/throwingDeps.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

async function open(path: string): Promise<Page> {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/${path}`);
  return page;
}

function planDeps(...turns: Turn[]) {
  return { ...throwingDeps(), planner: scriptedPlanner(turns), grounder: nameGrounder() };
}

const config = { variables: { email: "me@example.com", password: "hunter2" } };
const EMAIL: Wanted = { kind: "fill", target: "Email", variable: "email" };
const PASSWORD: Wanted = { kind: "fill", target: "Password", variable: "password" };
const SIGN_IN: Wanted = { kind: "click", target: "Sign in" };

describe("plan phase", () => {
  it("logs in with one plan call and one done call, then replays without any model", async () => {
    const store = new SqliteGraphStore(":memory:");
    const deps = planDeps([EMAIL, PASSWORD, SIGN_IN], "done");
    const task = "Sign in, please.";
    const first = await new Agent(await open("login.html"), config, { ...deps, store }).run(task);

    expect(first).toMatchObject({ success: true, steps: 3, llmCalls: 2, reason: "goal reached" });
    expect(first.transitions.map((t) => t.decidedBy)).toEqual(["llm", "llm", "llm"]);
    expect(first.transitions[0]?.action).toMatchObject({ value: "%email%" });
    expect(deps.calls()).toBe(0);
    expect(deps.planner.requests.map((r) => r.task)).toEqual([task, task]);
    expect(deps.planner.requests[1]?.history).toHaveLength(3);
    expect(JSON.stringify(deps.planner.requests)).not.toContain("hunter2");

    const warm = planDeps();
    const again = await open("login.html");
    const second = await new Agent(again, config, { ...warm, store }).run(task);
    expect(second).toMatchObject({ success: true, steps: 3, llmCalls: 0 });
    expect(second.metrics.byRung.graph).toBe(3);
    expect(warm.planner.requests).toHaveLength(0);
    expect(warm.grounder.requests).toHaveLength(0);
    store.close();
  });

  it("says at once that a made-up variable does not exist, and needs no careful plan", async () => {
    const made: Wanted = { kind: "fill", target: "Email", variable: "EMAIL_ADDRESS" };
    const deps = planDeps([made], [EMAIL, PASSWORD, SIGN_IN], "done");
    const page = await open("login.html");
    const result = await new Agent(page, { ...config, dbPath: ":memory:" }, deps).run("sign in");
    expect(result).toMatchObject({ success: true, steps: 3, llmCalls: 3 });
    const { careful, history } = deps.planner.requests[1] ?? {};
    expect(careful).toBe(false);
    expect(history).toMatchObject([
      {
        name: "Email",
        outcome: "failed",
        why: "there is no variable $EMAIL_ADDRESS (only $email, $password): write the words of the task that belong here",
      },
    ]);
  });

  it("follows a plan onto the next page, grounding a step that had no id", async () => {
    const page = await open("login.html");
    const orders: Wanted = { kind: "click", target: "Orders" };
    const deps = planDeps([EMAIL, PASSWORD, SIGN_IN, orders], "done");
    const result = await new Agent(page, { ...config, dbPath: ":memory:" }, deps).run("orders");

    expect(result).toMatchObject({ success: true, steps: 4, llmCalls: 2 });
    expect(deps.grounder.requests[3]?.step.candidateId).toBeNull();
    expect(result.transitions[3]?.decidedBy).toBe("ranker");
  });

  it("plans again after a step without effect", async () => {
    const deps = planDeps(
      [
        { kind: "click", target: "Get started" },
        { kind: "click", target: "Learn more" },
      ],
      [{ kind: "click", target: "Products" }],
      "done",
    );
    const page = await open("spa-tabs.html");
    const result = await new Agent(page, { dbPath: ":memory:" }, deps).run("show products");

    expect(result).toMatchObject({ success: true, steps: 2, llmCalls: 3 });
    expect(deps.planner.requests[1]?.history).toMatchObject([
      { name: "Get started", outcome: "no visible change" },
    ]);
  });

  it("never repeats an ineffective step; the cascade moves on and the planner judges", async () => {
    const cascade = scriptedDeps([{ role: "tab", name: "Products" }], "never");
    const getStarted: Wanted = { kind: "click", target: "Get started" };
    const planner = scriptedPlanner([[getStarted], [getStarted], "done"]);
    const deps = { ...cascade, planner, grounder: nameGrounder() };
    const page = await open("spa-tabs.html");
    const result = await new Agent(page, { dbPath: ":memory:" }, deps).run("show products");

    expect(planner.requests).toHaveLength(3);
    expect(result).toMatchObject({ success: true, steps: 2 });
    // 3 plans and 1 cascade decision: no separate done-check.
    expect(result.llmCalls).toBe(4);
    expect(cascade.llm.doGenerateCalls).toHaveLength(1);
  });

  it("accepts done only after a step, which the cascade may have taken", async () => {
    const cascade = scriptedDeps([{ role: "textbox", name: "Email" }], "never");
    const deps = { ...cascade, planner: scriptedPlanner(["done"]), grounder: nameGrounder() };
    const page = await open("login.html");
    const result = await new Agent(page, { ...config, dbPath: ":memory:" }, deps).run("log in");

    expect(result).toMatchObject({ success: true, steps: 1 });
    expect(deps.planner.requests).toHaveLength(2);
  });

  it("lets isDone decide instead of the planner, even before the first step", async () => {
    const deps = { ...planDeps(), isDone: async () => true };
    const page = await open("login.html");
    const result = await new Agent(page, { dbPath: ":memory:" }, deps).run("log in");

    expect(result).toMatchObject({ success: true, steps: 0, llmCalls: 0 });
    expect(deps.planner.requests).toHaveLength(0);
  });

  it("ends the run on a denied irreversible step, without cascade or recovery", async () => {
    const deps = planDeps([
      { kind: "fill", target: "Card holder", variable: "holder" },
      { kind: "press", target: "Card holder" },
    ]);
    const page = await open("form-enter.html");
    const agent = new Agent(page, { variables: { holder: "Ada" }, dbPath: ":memory:" }, deps);
    const result = await agent.run("pay");

    expect(result).toMatchObject({ success: false, steps: 1, llmCalls: 1, recoveries: 0 });
    expect(result.reason).toBe(
      'irreversible action denied; denied irreversible action "Card holder"',
    );
    expect(await page.evaluate("window.__sent")).toBeUndefined();
    expect(deps.calls()).toBe(0);
  });

  for (const [label, path] of [
    ["the field is cleared after Enter", "todo.html"],
    ["the field keeps its text after Enter", "todo.html?keep=1"],
  ] as const) {
    it(`adds two list items by fill and press when ${label}`, async () => {
      const milk: Wanted = { kind: "fill", target: "Todo", text: "buy milk" };
      const dog: Wanted = { kind: "fill", target: "Todo", text: "Walk the dog" };
      const enter: Wanted = { kind: "press", target: "Todo" };
      const deps = planDeps([milk, enter, dog, enter], "done");
      const page = await open(path);
      const result = await new Agent(page, { dbPath: ":memory:" }, deps).run(
        "add Buy Milk and walk the dog",
      );

      expect(result).toMatchObject({ success: true, steps: 4, llmCalls: 2 });
      expect(await page.locator("li").count()).toBe(2);
      expect(result.transitions.map((t) => t.action)).toMatchObject([
        { kind: "fill", literal: "buy milk" },
        { kind: "press" },
        { kind: "fill", literal: "Walk the dog" },
        { kind: "press" },
      ]);
      expect(deps.planner.requests[1]?.history.map((e) => e.text)).toEqual([
        "buy milk",
        undefined,
        "Walk the dog",
        undefined,
      ]);
    });
  }
});
