import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import type { PartChecker, PartCheckRequest, PartFinding, Planner } from "@desirepath/core";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { type Turn, type Wanted, nameGrounder, scriptedPlanner } from "./testing/scriptedPlan.js";
import { throwingDeps } from "./testing/throwingDeps.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const click = (target: string): Wanted => ({ kind: "click", target });
const DONE: Turn = { proof: [] };
const TICKET = "Kim looks after the broken lamp and has already started";

/** Finds a part shown when a proof has the words listed for it, as a model would. */
function wordChecker(
  shownBy: Record<string, string>,
): PartChecker & { requests: PartCheckRequest[] } {
  const requests: PartCheckRequest[] = [];
  const find = (part: string, req: PartCheckRequest): PartFinding => {
    const words = shownBy[part] ?? "?";
    const best = req.proofs.find((p) => p.kind === "page" && p.text.includes(words));
    return { part, shown: best ? 1 : 0, contradicted: 0, missing: best ? 0 : 1, idle: 0, best };
  };
  return {
    requests,
    check: async (req) => {
      requests.push(req);
      return req.parts.map(({ text }) => find(text, req));
    },
  };
}

async function open(): Promise<Page> {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/desk.html`);
  return page;
}

describe("a planner whose done is checked part by part", () => {
  it("is told the part it forgot, never has to name a proof, and the run can be replayed", async () => {
    const store = new SqliteGraphStore(":memory:");
    const planner = scriptedPlanner([
      [click("Broken lamp"), click("Give to Kim")],
      DONE,
      [click("Begin work")],
      DONE,
    ]);
    const partChecker = wordChecker({
      "Kim looks after the broken lamp": "Assignee: Kim",
      "has already started": "State: Under way",
    });
    const deps = { ...throwingDeps(), planner, partChecker, grounder: nameGrounder(), store };
    const result = await new Agent(await open(), {}, deps).run(TICKET);
    expect(result).toMatchObject({ success: true, steps: 3, llmCalls: 4 });
    expect(planner.requests.map((r) => r.bareDone)).toEqual([true, true, true, true]);
    expect(planner.requests[2]?.doubts?.join()).toContain("has already started");
    expect(planner.requests[2]?.doubts?.join()).not.toContain("Kim");
    // Asked again without thinking first.
    expect(planner.requests[2]?.careful).toBe(false);
    expect(partChecker.requests).toHaveLength(2);

    const again = await new Agent(await open(), {}, { ...throwingDeps(), store }).run(TICKET);
    expect(again).toMatchObject({ success: true, llmCalls: 0 });
    store.close();
  });

  it("thinks only about the third claim in a row, and then fails honestly", async () => {
    const planner = scriptedPlanner([[click("Broken lamp"), click("Give to Kim")], DONE]);
    const partChecker = wordChecker({ "Kim looks after the broken lamp": "Assignee: Kim" });
    const deps = { ...throwingDeps(), planner, partChecker, grounder: nameGrounder() };
    const agent = new Agent(await open(), { dbPath: ":memory:" }, deps);
    const result = await agent.run(TICKET);
    expect(result).toMatchObject({ success: false, steps: 2, llmCalls: 4 });
    expect(result.reason).toContain("has already started");
    expect(planner.requests.map((r) => r.careful)).toEqual([false, false, false, true]);
  });
});

describe("a plan that says it completes the task", () => {
  const STEPS = [click("Broken lamp"), click("Give to Kim"), click("Begin work")];

  /** How many times the parts had been asked about when the planner began and when it had answered. */
  async function run(turns: readonly Turn[]) {
    const partChecker = wordChecker({
      "Kim looks after the broken lamp": "Assignee: Kim",
      "has already started": "State: Under way",
    });
    const scripted = scriptedPlanner(turns);
    const asked: number[][] = [];
    const planner: Planner = {
      plan: async (request, signal) => {
        const before = partChecker.requests.length;
        const answer = await scripted.plan(request, signal);
        await sleep(200);
        asked.push([before, partChecker.requests.length]);
        return answer;
      },
    };
    const deps = { ...throwingDeps(), planner, partChecker, grounder: nameGrounder() };
    const result = await new Agent(await open(), { dbPath: ":memory:" }, deps).run(TICKET);
    return { result, asked, checks: partChecker.requests.length };
  }

  it("has its parts checked by the time the planner says that it is done, and only once", async () => {
    const { result, asked, checks } = await run([{ complete: STEPS }, DONE]);
    expect(result).toMatchObject({ success: true, steps: 3, llmCalls: 2 });
    expect(asked).toEqual([
      [0, 0],
      [1, 1],
    ]);
    expect(checks).toBe(1);
  });

  it("does not end the run by itself: the planner looks at the page, too", async () => {
    const { result } = await run([{ complete: STEPS.slice(0, 2) }, STEPS.slice(2), DONE]);
    expect(result).toMatchObject({ success: true, steps: 3, llmCalls: 3 });
  });

  it("is checked after the planner's word when it did not say so", async () => {
    const { result, asked } = await run([STEPS, DONE]);
    expect(result).toMatchObject({ success: true, steps: 3, llmCalls: 2 });
    expect(asked).toEqual([
      [0, 0],
      [0, 0],
    ]);
  });
});
