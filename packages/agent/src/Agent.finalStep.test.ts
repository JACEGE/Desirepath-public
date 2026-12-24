import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PartChecker, StepChecker } from "@desirepath/core";
import { type Harness, startHarness } from "./testing/harness.js";
import { runScripted } from "./testing/scriptAnswers.js";
import type { Turn, Wanted } from "./testing/scriptedPlan.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const task = "Reserve a sailing boat at the north pier or else at the south pier";
const click = (target: string): Wanted => ({ kind: "click", target });
const [next, back, book] = [click("Continue"), click("Back"), click("Reserve now")];
const browserBack: Wanted = { kind: "back", target: "Boat hire" };
const south: Wanted = { kind: "select", target: "Pier", text: "South pier" };
const WRONG = [next, click("Rowing boat"), next];
const RIGHT = [back, back, south, next, click("Sailing boat"), next, book];

const LONGER_THAN_A_CHOICE_WAITS_MS = 900;

const objecting: StepChecker = {
  check: async ({ steps }) => {
    await new Promise((resolve) => setTimeout(resolve, LONGER_THAN_A_CHOICE_WAITS_MS));
    return steps.flatMap((step) =>
      step.target === "Rowing boat" ? [{ step, concern: "differs" as const }] : [],
    );
  },
};

/** Judges the page's text; `mistaken` = so many answers find a contradiction whatever it says. */
function pageChecker(mistaken = 0): PartChecker & { calls: number } {
  const checker = {
    calls: 0,
    check: async ({ parts, page }: Parameters<PartChecker["check"]>[0]) => {
      checker.calls += 1;
      const wrong = !page.text.includes("Sailing boat,") || checker.calls <= mistaken;
      const best = { kind: "page" as const, text: page.text };
      return parts.map(({ text: part }) => ({
        part,
        shown: wrong ? 0.05 : 1,
        contradicted: wrong ? 0.95 : 0,
        missing: 0,
        idle: 0,
        best,
      }));
    },
  };
  return checker;
}

async function run(
  plans: Turn[],
  deps: { stepChecker?: StepChecker; partChecker?: PartChecker } = {},
  query = "",
) {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/boat-steps.html${query}`);
  const outcome = await runScripted({ page, plans, answers: [], task, deps });
  return { ...outcome, booked: await page.evaluate("window.booked") };
}

describe("a refused back button", () => {
  it("does not end the plan when the next step's element is there", async () => {
    const { result, booked, planner } = await run([WRONG, [browserBack, ...RIGHT], "done"]);
    expect(result).toMatchObject({ success: true, llmCalls: 3 });
    expect(booked).toEqual(["Sailing boat, South pier"]);
    expect(planner.requests[2]?.history.map((e) => e.outcome)).toContain("failed");
  }, 30_000);

  it("ends the plan when it is not", async () => {
    const { planner } = await run([
      [next, browserBack, click("Harbour map"), next],
      [next],
      "done",
    ]);
    expect(planner.requests[1]?.page.text).toContain("Which boat?");
    expect(planner.requests[1]?.careful).toBe(false);
  }, 30_000);
});

describe("an objection", () => {
  it("stays in the prompt until the choice was replaced, whatever else is asked meanwhile", async () => {
    const plans: Turn[] = [
      [next, click("Rowing boat")],
      [click("Harbour map")],
      [back],
      [south, next],
      [click("Sailing boat")],
      [next, book],
      "done",
    ];
    const { planner, booked } = await run(plans, { stepChecker: objecting });
    // The page remembers the boat, so going back alone settles nothing.
    expect(planner.requests.slice(0, 6).map((r) => r.objections?.length)).toEqual([
      0, 1, 1, 1, 1, 0,
    ]);
    expect(booked).toEqual(["Sailing boat, South pier"]);
  }, 30_000);
});

describe("a final step", () => {
  it("is held back while the run contradicts the task, until that is corrected", async () => {
    const partChecker = pageChecker();
    const { result, planner, booked } = await run([WRONG, "done", [book], RIGHT, "done"], {
      partChecker,
    });
    expect(result).toMatchObject({ success: true });
    expect(booked).toEqual(["Sailing boat, South pier"]);
    const held = planner.requests[3];
    expect(held?.careful).toBe(true);
    expect(held?.contradicted?.parts.join()).toContain("something else than");
  }, 30_000);

  it("is held back after an objection nobody settled", async () => {
    const { booked, result } = await run([[...WRONG, book], [next, book], RIGHT, "done"], {
      stepChecker: objecting,
      partChecker: pageChecker(),
    });
    expect(result.success).toBe(true);
    expect(booked).toEqual(["Sailing boat, South pier"]);
  }, 30_000);

  it.each(["Reserve now", "Pay now"])(
    "%s is never done when the planner does not correct it, and the run says why",
    async (final) => {
      const { result, booked, cascadeCalls } = await run(
        [WRONG, "done", [click(final)]],
        { partChecker: pageChecker() },
        `?final=${final}`,
      );
      expect(booked).toBeUndefined();
      expect(result.success).toBe(false);
      expect(result.reason).toMatch(/^not finished.*something else than/);
      expect(cascadeCalls()).toBe(0);
    },
    30_000,
  );

  it("is done after a mistaken contradiction that the next check does not repeat", async () => {
    const right = [south, next, click("Sailing boat"), next];
    const partChecker = pageChecker(1);
    const { result, booked } = await run([right, "done", [book], "done"], { partChecker });
    expect(result.success).toBe(true);
    expect(booked).toEqual(["Sailing boat, South pier"]);
    expect(partChecker.calls).toBe(3);
  }, 30_000);

  it("costs no check in a run nothing was said against", async () => {
    const partChecker = pageChecker();
    await run([[south, next, click("Sailing boat"), next, book], "done"], { partChecker });
    expect(partChecker.calls).toBe(1);
  }, 30_000);
});
