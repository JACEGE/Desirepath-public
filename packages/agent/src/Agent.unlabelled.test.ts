import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { CascadeGrounder } from "@desirepath/decision";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { runScripted } from "./testing/scriptAnswers.js";
import type { Turn } from "./testing/scriptedPlan.js";
import { throwingDeps } from "./testing/throwingDeps.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

async function open(): Promise<Page> {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/unlabelled.html`);
  return page;
}

const TASK = "Enter as the member Ada Byron";
const variables = { member: "Ada Byron" };
const PLAN: Turn = [
  { kind: "click", target: "Members" },
  { kind: "select", target: "Your Name", variable: "member" },
  { kind: "click", target: "Enter" },
];
const DONE: Turn = { proof: [{ part: "Enter as the member %member%", shownBy: "Hello %member%" }] };

describe("fields without an accessible name", () => {
  it("are found by the text next to them, and again on replay without a model", async () => {
    const store = new SqliteGraphStore(":memory:");
    const { result, planner } = await runScripted({
      page: await open(),
      plans: [PLAN, DONE],
      answers: [],
      task: TASK,
      config: { variables },
      deps: { store, grounder: new CascadeGrounder() },
    });
    expect(result).toMatchObject({ success: true, steps: 3, reason: "goal reached" });
    expect(planner.requests).toHaveLength(2);
    // The switcher is called by what it shows, which is a variable's value here.
    expect(planner.requests[1]?.candidates[0]).toMatchObject({
      name: "%member%",
      nameFrom: "choice",
    });

    const page = await open();
    const again = await new Agent(page, { variables }, { ...throwingDeps(), store }).run(TASK);
    expect(again).toMatchObject({ success: true, steps: 3, llmCalls: 0 });
    expect(await page.locator("h1").innerText()).toBe("Hello Ada Byron !!");
    store.close();
  }, 30_000);
});
