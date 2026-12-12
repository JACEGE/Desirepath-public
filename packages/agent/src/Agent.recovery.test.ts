import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { transitionKey } from "@desirepath/core";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import type { AgentConfigInput } from "./config.js";
import { type Harness, scriptedDeps, startHarness } from "./testing/harness.js";
import { preferenceDeps } from "./testing/preferenceLlm.js";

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

const guideRead = (p: Page) => p.getByRole("heading", { name: "Guide" }).isVisible();
const GOAL = "read the guide";
const ONE_DEAD_END = ["Pricing", "Guide", "Request quote"];
/** Pricing and then Support are dead ends; Guide is third choice. */
const TWO_DEAD_ENDS = ["Pricing", "Support", "Guide", "Request quote", "Open ticket"];

async function run(config: AgentConfigInput, prefs = ONE_DEAD_END) {
  const store = new SqliteGraphStore(":memory:");
  const page = await open("dead-end.html");
  const model = preferenceDeps(prefs);
  const agent = new Agent(page, config, { ...model.deps, isDone: guideRead, store });
  const result = await agent.run(GOAL);
  return { page, store, result, prompts: model.prompts };
}

describe("recovery (dead-end.html)", () => {
  it("goes back to the entry point, avoids the dead end and reaches the goal", async () => {
    const { page, store, result, prompts } = await run({});
    expect(result).toMatchObject({ success: true, recoveries: 1 });
    expect(result.reason).toBe("goal reached (after 1 recovery attempt)");
    expect(page.url()).toMatch(/dead-end\.html#\/guide$/);
    // attempt 1: Pricing -> Request quote (no effect); attempt 2: Guide
    expect(
      result.transitions.map((t) => ("target" in t.action ? t.action.target.name : "-")),
    ).toEqual(["Pricing", "Request quote", "Guide"]);
    expect(result.steps).toBe(3);
    // the retry's first decision (3rd prompt) no longer offers the choice that led into the dead end
    expect(prompts).toHaveLength(3);
    expect(prompts[0]).toContain('"Pricing"');
    expect(prompts[2]).not.toContain('"Pricing"');
    expect(prompts[2]).toContain('"Support"');
    // the dead-end edges were demoted in the graph
    const graph = store.loadGraph();
    const failures = result.transitions
      .slice(0, 2)
      .map((t) => graph.get(transitionKey(t))?.stats.failures);
    expect(failures).toEqual([1, 1]);
    store.close();
  });

  it("respects maxAttempts: two dead ends need two recoveries", async () => {
    const one = await run({ recovery: { maxAttempts: 1 } }, TWO_DEAD_ENDS);
    // Support is the second dead end: out of attempts, the run fails and says so
    expect(one.result).toMatchObject({ success: false, recoveries: 1 });
    expect(one.result.reason).toContain("(after 1 recovery attempt)");
    one.store.close();

    const two = await run({ recovery: { maxAttempts: 2 } }, TWO_DEAD_ENDS);
    expect(two.result).toMatchObject({ success: true, recoveries: 2 });
    expect(two.result.reason).toBe("goal reached (after 2 recovery attempts)");
    two.store.close();
  });

  it("is off when disabled: the run fails the old way", async () => {
    for (const recovery of [{ enabled: false }, { maxAttempts: 0 }]) {
      const { result, store } = await run({ recovery });
      expect(result).toMatchObject({
        success: false,
        recoveries: 0,
        reason: "no actionable candidates left",
      });
      store.close();
    }
  });

  it("runs the retries on the escalated rungs when deps provide them", async () => {
    const page = await open("dead-end.html");
    const first = preferenceDeps(TWO_DEAD_ENDS);
    const stronger = preferenceDeps(["Guide"]);
    const agent = new Agent(
      page,
      {},
      {
        ...first.deps,
        recoveryRungs: stronger.deps.rungs,
        isDone: guideRead,
        store: new SqliteGraphStore(":memory:"),
      },
    );
    const result = await agent.run(GOAL);
    expect(result).toMatchObject({ success: true, recoveries: 1 });
    expect(first.prompts).toHaveLength(2);
    expect(stronger.prompts).toHaveLength(1);
    agent.close();
  });

  it("uses the same rungs on retries when escalation is turned off", async () => {
    const page = await open("dead-end.html");
    const first = preferenceDeps(TWO_DEAD_ENDS);
    const stronger = preferenceDeps(["Guide"]);
    const config = { recovery: { escalate: false } };
    const agent = new Agent(page, config, {
      ...first.deps,
      recoveryRungs: stronger.deps.rungs,
      isDone: guideRead,
      store: new SqliteGraphStore(":memory:"),
    });
    await agent.run(GOAL);
    expect(stronger.prompts).toHaveLength(0);
    agent.close();
  });
});

describe("recovery and side effects (login.html)", () => {
  const LOGIN = [
    { role: "textbox", name: "Email" },
    { role: "textbox", name: "Password" },
    { role: "button", name: "Sign in" },
    { role: "button", name: "Orders" },
    { role: "button", name: "Account" },
  ];

  it("does not redo a step with side effects: fails with the reason instead", async () => {
    const page = await open("login.html");
    const deps = scriptedDeps(LOGIN, "never on this page");
    const config = { variables: { email: "me@example.com", password: "hunter2" } };
    const agent = new Agent(page, config, { ...deps, store: new SqliteGraphStore(":memory:") });
    const result = await agent.run("open settings");
    expect(result.success).toBe(false);
    expect(result.recoveries).toBe(0);
    expect(result.reason).toMatch(/^no decision/);
    expect(result.reason).toContain('recovery skipped: a step with side effects (click "Sign in")');
    // nothing was undone or repeated: still logged in on the dashboard
    expect(await page.getByRole("button", { name: "Log out" }).isVisible()).toBe(true);
    agent.close();
  });
});
