import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PartChecker, StepCheckRequest, StepChecker } from "@desirepath/core";
import { type Harness, startHarness } from "./testing/harness.js";
import { runScripted } from "./testing/scriptAnswers.js";
import type { Turn, Wanted } from "./testing/scriptedPlan.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const click = (target: string): Wanted => ({ kind: "click", target });
const IN_WORK: Wanted = { kind: "select", target: "Stage", text: "In work" };
const DONE: Turn = { proof: [] };

const stageChecker: PartChecker = {
  check: async (req) =>
    req.parts.map(({ text }) => {
      const best = req.proofs.find((p) => p.kind === "page" && p.text.includes("Stage: In work"));
      const [shown, missing] = best ? [1, 0] : [0, 1];
      return { part: text, shown, contradicted: 0, missing, idle: 0, best };
    }),
};

function objectingUnlessMissing() {
  const requests: StepCheckRequest[] = [];
  const checker: StepChecker = {
    check: async (req) => {
      requests.push(req);
      if (req.missing?.join().includes("already working")) return [];
      return req.steps
        .filter((step) => step.target === "Stage")
        .map((step) => ({ step, concern: "differs" }));
    },
  };
  return { checker, requests };
}

describe("steps that answer what a check of the finished work found missing", () => {
  it("are compared with the task knowing that, also in the plans after the first", async () => {
    const { checker, requests } = objectingUnlessMissing();
    const page = await h.newPage();
    await page.goto(`${h.server.baseUrl}/repair-shop.html`);
    const { result, planner } = await runScripted({
      page,
      plans: [[click("Old radio")], DONE, [click("Edit")], [IN_WORK, click("Save")], DONE],
      answers: [],
      task: "Priya is already working on the old radio",
      config: { variables: { mechanic: "Priya" } },
      deps: { stepChecker: checker, partChecker: stageChecker },
    });
    expect(result).toMatchObject({ success: true, llmCalls: 5 });
    expect(await page.evaluate("window.__steps")).toEqual(["saved In work"]);
    expect(planner.requests.flatMap((r) => r.objections ?? [])).toEqual([]);
    const stage = requests.find((r) => r.steps.some((s) => s.target === "Stage"));
    expect(stage?.missing?.join()).toContain("%mechanic% is already working");
    expect(JSON.stringify(requests)).not.toContain("Priya");
  }, 30_000);
});

describe("a choice whose own check is still out", () => {
  it("is not carried out before the answer is there", async () => {
    const checker: StepChecker = {
      check: async (req) => {
        await new Promise((resolve) => setTimeout(resolve, 200));
        return req.steps
          .filter((step) => step.target === "Send it by post")
          .map((step) => ({ step, concern: "differs" }));
      },
    };
    const page = await h.newPage();
    await page.goto(`${h.server.baseUrl}/repair-shop.html?ways`);
    const { result } = await runScripted({
      page,
      plans: [
        [click("Send it by post"), click("Order")],
        [click("Pick it up"), click("Order")],
        "done",
      ],
      answers: [],
      task: "Order the old radio for pickup",
      deps: { stepChecker: checker },
    });
    expect(result.success).toBe(true);
    expect(await page.evaluate("window.__steps")).toEqual(["picked pickup", "ordered pickup"]);
  }, 30_000);
});
