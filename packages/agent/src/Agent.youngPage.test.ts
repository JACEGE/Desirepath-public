import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { nameGrounder, scriptedPlanner, type Turn, type Wanted } from "./testing/scriptedPlan.js";
import { throwingDeps } from "./testing/throwingDeps.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const click = (target: string): Wanted => ({ kind: "click", target });
const PLAN = [click("Harbour"), click("Timetable")];

async function visit(turns: Turn[], store: SqliteGraphStore) {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/harbour-start.html`);
  const planner = scriptedPlanner(turns);
  const deps = { ...throwingDeps(), planner, grounder: nameGrounder(), store };
  const agent = new Agent(page, { dbPath: ":memory:" }, deps);
  const { success } = await agent.run("Open the timetable of the harbour");
  return { success, log: await page.evaluate("window.__log"), asked: planner.requests.length };
}

describe("a button on a page that was just opened and has not been taken over by its script", () => {
  it("is pressed once somebody listens to it, in a plan and in its repeat", async () => {
    const store = new SqliteGraphStore(":memory:");
    const log = ["whole", "used"];
    expect(await visit([PLAN, "done"], store)).toEqual({ success: true, log, asked: 2 });
    expect(await visit([], store)).toEqual({ success: true, log, asked: 0 });
  });
});
