import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { StepCheckRequest, StepChecker, StepConcern } from "@desirepath/core";
import { type Harness, startHarness } from "./testing/harness.js";
import { runScripted } from "./testing/scriptAnswers.js";
import type { Turn, Wanted } from "./testing/scriptedPlan.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const click = (target: string): Wanted => ({ kind: "click", target });
const LOGIN: Wanted[] = [{ kind: "fill", target: "User", text: "ada" }, click("Log in")];

/** Objects to the steps on these targets each time it is asked about them. */
function objecting(to: Record<string, StepConcern>, delayMs = 0) {
  const requests: StepCheckRequest[] = [];
  const checker: StepChecker = {
    check: async (req) => {
      requests.push(req);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return req.steps.flatMap((step) => {
        const concern = to[step.target];
        return concern ? [{ step, concern }] : [];
      });
    },
  };
  return { checker, requests };
}

async function run(query: string, plans: Turn[], stepChecker?: StepChecker) {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/rooms.html${query}`);
  const task = "Book the large room for the choir, or the cellar if it is taken";
  const outcome = await runScripted({
    page,
    plans,
    answers: [],
    task,
    deps: { stepChecker },
  });
  return { ...outcome, page, steps: await page.evaluate("window.__steps") };
}

describe("a step that picks something else than the task asks for", () => {
  const WRONG = [click("Small room"), click("Reserve")];

  it("is objected to before anything is submitted, and planned again without thinking", async () => {
    const { checker, requests } = objecting({ "Small room": "differs" }, 100);
    const { result, planner, steps } = await run(
      "?rooms",
      [WRONG, [click("Cellar"), click("Reserve")], "done"],
      checker,
    );
    expect(result).toMatchObject({ success: true, llmCalls: 3 });
    expect(steps).toEqual(["reserved cellar"]);
    expect(requests[0]).toMatchObject({ next: false, steps: [{ target: "Small room" }] });
    expect(planner.requests[1]).toMatchObject({
      careful: false,
      objections: [{ step: { target: "Small room" }, concern: "differs" }],
    });
    expect(planner.requests[2]?.objections).toEqual([]);
  }, 30_000);
});

describe("a step on a page the planner had not seen", () => {
  it("is checked with the page as it is now, once per page, before a button is clicked", async () => {
    const { checker, requests } = objecting({ "New booking": "first" }, 100);
    const choir: Wanted = { kind: "select", target: "Account", text: "Choir" };
    const { result, planner, steps } = await run(
      "",
      [
        [...LOGIN, click("New booking"), click("Cellar"), click("Reserve")],
        [choir, click("New booking"), click("Cellar"), click("Reserve")],
        "done",
      ],
      checker,
    );
    expect(result).toMatchObject({ success: true, llmCalls: 3 });
    expect(steps).toEqual(["new booking for Choir", "reserved cellar"]);
    expect(planner.requests[1]?.objections).toMatchObject([
      { step: { target: "New booking" }, concern: "first" },
    ]);
    const blind = requests.filter((r) => r.next);
    expect(blind.map((r) => r.steps.map((s) => s.target))).toEqual([["New booking"], ["Cellar"]]);
    expect(blind[0]?.page.text).toContain("Account: Private");
    expect(blind[0]?.history).toHaveLength(2);
  }, 30_000);
});

describe("a planner that insists", () => {
  it("is asked once more, with thinking, and then the step is done and not objected to again", async () => {
    const { checker, requests } = objecting({ "New booking": "first" });
    const again = [click("New booking")];
    const { result, planner, steps } = await run(
      "",
      [[...LOGIN, ...again], again, again, [click("Cellar"), click("Reserve")], "done"],
      checker,
    );
    expect(result.success).toBe(true);
    expect(steps).toEqual(["new booking for Private", "reserved cellar"]);
    expect(planner.requests.map((r) => r.careful)).toEqual([false, false, true, false, false]);
    expect(planner.requests.map((r) => r.objections?.length)).toEqual([0, 1, 1, 0, 0]);
    expect(requests.filter((r) => r.steps[0]?.target === "New booking")).toHaveLength(1);
  }, 30_000);
});

describe("a checker that does not help", () => {
  const PLANS: Turn[] = [
    [...LOGIN, click("New booking")],
    [click("Cellar"), click("Reserve")],
    "done",
  ];
  const DONE = ["new booking for Private", "reserved cellar"];

  it("is not waited for longer than a moment", async () => {
    const silent: StepChecker = { check: () => new Promise(() => undefined) };
    const { result, steps } = await run("", PLANS, silent);
    expect(result).toMatchObject({ success: true, llmCalls: 3 });
    expect(steps).toEqual(DONE);
  }, 30_000);

  it("changes nothing when it fails, except for a line in the log", async () => {
    const broken: StepChecker = { check: () => Promise.reject(new Error("no network")) };
    const { result, steps, logs } = await run("", PLANS, broken);
    expect(result).toMatchObject({ success: true, llmCalls: 3 });
    expect(steps).toEqual(DONE);
    expect(logs.join()).toContain("step check failed");
  }, 30_000);
});

describe("a choice the page shows but does not offer", () => {
  it("is shown to the planner, and a step that wants it fails with the reason", async () => {
    const { result, planner, steps } = await run("?rooms", [
      [click("Large room"), click("Reserve")],
      [click("Cellar"), click("Reserve")],
      "done",
    ]);
    expect(planner.requests[0]?.page.unavailable).toEqual(["Large room (radio)"]);
    expect(planner.requests[0]?.candidates.map((c) => c.name)).not.toContain("Large room");
    expect(planner.requests[1]?.history.at(-1)).toMatchObject({
      name: "Large room",
      outcome: "failed",
      why: "is disabled on this page",
    });
    expect(result.success).toBe(true);
    expect(steps).toEqual(["reserved cellar"]);
  }, 30_000);
});
