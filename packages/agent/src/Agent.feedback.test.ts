import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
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

const memory = { dbPath: ":memory:" };

describe("what the planner learns about its steps", () => {
  it("sees a failed action in the history", async () => {
    const wrong: Wanted = { kind: "fill", target: "Sign in", text: "x" };
    const deps = planDeps([wrong], []);
    const page = await open("login.html");
    await new Agent(page, memory, { ...deps, rungs: [] }).run("log in");

    expect(deps.planner.requests[1]?.history).toMatchObject([
      { kind: "fill", name: "Sign in", outcome: "failed" },
    ]);
  });

  it("goes back from a wrong page without grounding and is told which page it left", async () => {
    const products: Wanted = { kind: "click", target: "Products" };
    const back: Wanted = { kind: "back", target: "Products page" };
    const deps = planDeps([products], [back], "done");
    const page = await open("spa-tabs.html");
    const result = await new Agent(page, memory, deps).run("stay home");

    expect(result).toMatchObject({ success: true, steps: 2 });
    expect(result.transitions[1]?.action).toEqual({ kind: "back" });
    expect(deps.grounder.requests).toHaveLength(1);
    expect(page.url()).not.toContain("products");
    const left = deps.planner.requests[2]?.history[1];
    expect(left?.name).toBe("Back, leaving the wrong page: SPA Tabs Fixture - products");
    expect(left?.outcome).toBe("state changed");
  });

  it("does not go back before the run did anything", async () => {
    const deps = planDeps([{ kind: "back", target: "start" }], []);
    const page = await open("spa-tabs.html");
    const result = await new Agent(page, memory, { ...deps, rungs: [] }).run("x");

    expect(result).toMatchObject({ success: false, steps: 0 });
    expect(page.url()).toContain("spa-tabs.html");
  });

  it("may click a sort header twice when the first click changed the rows", async () => {
    const sort: Wanted = { kind: "click", target: "Last Name" };
    const proof = [{ part: "sort by last name", shownBy: "Bach, Doe, Smith" }];
    const deps = planDeps([sort], [sort], { proof });
    const page = await open("sortable.html");
    const result = await new Agent(page, memory, deps).run("sort by last name");

    expect(result).toMatchObject({ success: true, steps: 2, llmCalls: 3 });
  });

  it("gives a stuck planner's cascade only a few steps, then plans again", async () => {
    const script = ["Name", "Email", "Message"].map((name) => ({ role: "textbox", name }));
    const cascade = scriptedDeps(script, "never");
    // Empty, empty again when asked to be careful, then done after the cascade's steps.
    const planner = scriptedPlanner([[], [], "done"]);
    const deps = { ...cascade, planner, grounder: nameGrounder() };
    const variables = { name: "Ada", email: "ada@example.com", message: "Hi" };
    const page = await open("form.html");
    const config = { ...memory, variables, planFallbackSteps: 2 };
    const result = await new Agent(page, config, deps).run("fill the form");

    expect(result).toMatchObject({ success: true, steps: 2, llmCalls: 5 });
    expect(planner.requests[2]?.history).toHaveLength(2);
  });
});
