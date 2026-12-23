import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { type Turn, nameGrounder, scriptedPlanner } from "./testing/scriptedPlan.js";
import { throwingDeps } from "./testing/throwingDeps.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const deps = (...turns: Turn[]) => ({
  ...throwingDeps(),
  planner: scriptedPlanner(turns),
  grounder: nameGrounder(),
});

async function start() {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/login.html`);
  return page;
}

describe("opening an address", () => {
  it("goes there, and replays the step without a model", async () => {
    const store = new SqliteGraphStore(":memory:");
    const page = await start();
    const d = deps([{ kind: "open", target: "/todo.html" }], "done");
    const first = await new Agent(page, {}, { ...d, store }).run("show the list");
    expect(first).toMatchObject({ success: true, steps: 1 });
    expect(first.transitions[0]?.action).toEqual({
      kind: "goto",
      url: `${h.server.baseUrl}/todo.html`,
    });

    const again = await start();
    const second = await new Agent(again, {}, { ...deps(), store }).run("show the list");
    expect(second).toMatchObject({ success: true, llmCalls: 0 });
    expect(again.url()).toContain("/todo.html");
    store.close();
  });

  it("takes a wrong guess back and tells the planner", async () => {
    const page = await start();
    const d = deps(
      [{ kind: "open", target: "/no-such-page.html" }],
      [{ kind: "open", target: "/logout.html" }],
      "done",
    );
    await new Agent(page, { dbPath: ":memory:" }, d).run("show the list");
    expect(page.url()).toContain("/login.html");
    expect(d.planner.requests[1]?.history).toMatchObject([
      { name: "Open the address /no-such-page.html (no such page)", outcome: "failed" },
    ]);
    expect(d.planner.requests[1]?.page.url).toContain("/login.html");
  });
});
