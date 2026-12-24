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
type IsWrong = (target: string, pageText: string, next: boolean) => boolean;

type Args = {
  path: string;
  task: string;
  plans: Turn[];
  isWrong: IsWrong;
  concern?: StepConcern;
};

async function run(args: Args) {
  const requests: StepCheckRequest[] = [];
  const stepChecker: StepChecker = {
    check: async (req) => {
      requests.push(req);
      const wrong = req.steps.filter((step) => args.isWrong(step.target, req.page.text, req.next));
      return wrong.map((step) => ({ step, concern: args.concern ?? "differs" }));
    },
  };
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/${args.path}`);
  const { plans, task } = args;
  const outcome = await runScripted({ page, plans, answers: [], task, deps: { stepChecker } });
  const asked = requests.map((r) => ({ next: r.next, targets: r.steps.map((s) => s.target) }));
  return { ...outcome, asked, done: await page.evaluate("window.__steps") };
}

describe("choices on a page the planner had not seen", () => {
  const task = "Reserve a blue shirt in small";
  const isWrong: IsWrong = (target) => target === "Large";
  const blind = [click("Order a shirt"), click("Blue"), click("Large"), click("Reserve")];
  const better = [click("Small"), click("Reserve")];

  it("are all compared with the task, in one request beside the one for the next step", async () => {
    const plans: Turn[] = [blind, better, "done"];
    const { result, planner, asked, done } = await run({
      path: "shirts.html",
      task,
      plans,
      isWrong,
    });
    expect(done).toEqual(["Blue Small"]);
    expect(result.success).toBe(true);
    expect(asked.slice(0, 2)).toEqual([
      { next: true, targets: ["Blue"] },
      { next: false, targets: ["Large", "Reserve"] },
    ]);
    expect(planner.requests[1]?.objections).toMatchObject([
      { step: { target: "Large" }, concern: "differs" },
    ]);
  }, 30_000);

  it("are compared, too, when they are plain buttons", async () => {
    const plans: Turn[] = [blind, better, "done"];
    const { done } = await run({ path: "shirts.html?plain", task, plans, isWrong });
    expect(done).toEqual(["Blue Small"]);
  }, 30_000);

  it("are compared, too, when they come after a button that leaves the page as it is", async () => {
    const [order, blue, large, reserve] = blind as [Wanted, Wanted, Wanted, Wanted];
    const plans: Turn[] = [[order, blue, click("Size chart"), large, reserve], better, "done"];
    const { asked, done } = await run({ path: "shirts.html", task, plans, isWrong });
    expect(done).toEqual(["Blue Small"]);
    expect(asked).toContainEqual({ next: false, targets: ["Large"] });
  }, 30_000);
});

describe("what a step adds to the page", () => {
  it("is a new page when it is a form: something else may have to be chosen first", async () => {
    const amount: Wanted = { kind: "fill", target: "Amount", text: "80" };
    const savings: Wanted = { kind: "select", target: "From", text: "Savings account" };
    const { asked, done } = await run({
      path: "bank.html",
      task: "Transfer 80 euro from my savings account",
      plans: [
        [click("New transfer"), amount, click("Continue")],
        [savings, amount, click("Continue")],
        "done",
      ],
      isWrong: (target, _, next) => next && target === "Amount",
      concern: "first",
    });
    expect(asked[0]).toEqual({ next: true, targets: ["Amount"] });
    expect(done).toEqual(["80 from Savings account"]);
  }, 30_000);

  it("is no new page when it is one more entry of what was typed", async () => {
    const add = (text: string): Wanted[] => [
      { kind: "fill", target: "Todo", text },
      { kind: "press", target: "Todo" },
    ];
    const items = ["buy milk", "walk the dog", "write report"];
    const { asked, result } = await run({
      path: "todo.html",
      task: "Add buy milk, walk the dog and write report, then tick walk the dog",
      plans: [[...items.flatMap(add), click("Toggle walk the dog 1")], "done"],
      isWrong: () => false,
    });
    expect(result.steps).toBe(7);
    expect(asked).toEqual([
      { next: true, targets: ["Todo"] },
      { next: false, targets: ["Todo"] },
      { next: true, targets: ["Toggle walk the dog 1"] },
    ]);
  }, 30_000);
});

describe("questions that look alike at one address", () => {
  const task = "Fill in the form: first visit, no insurance, no newsletter";
  const DONE = [
    "Is this your first visit? Yes",
    "Add travel insurance for 49 euro? No",
    "Get the newsletter? No",
  ];
  const next = click("Next");
  const [yes, no] = [click("Yes"), click("No")];
  const isWrong: IsWrong = (target, text) => target === "Yes" && /insurance|newsletter/.test(text);

  it.each([
    ["next", [click("Start"), yes, next, yes, next, no, next], [no, next, no, next]],
    ["buttons", [click("Start"), yes, yes, no], [no, no]],
    ["chat", [click("Start"), yes, yes, no], [no, no]],
    ["auto", [click("Start"), yes, yes, no], [no, no]],
  ])(
    "are each compared with their own answer (%s)",
    async (how, wrong, right) => {
      const path = `questions.html?how=${how}`;
      const { result, done } = await run({ path, task, plans: [wrong, right, "done"], isWrong });
      expect(done).toEqual(DONE);
      expect(result.success).toBe(true);
    },
    30_000,
  );

  it("are still compared after an objection to the same word", async () => {
    const stillWrong = [no, next, yes, next];
    const plans: Turn[] = [
      [click("Start"), yes, next, yes, next, yes, next],
      stillWrong,
      stillWrong,
      [no, next],
      "done",
    ];
    const { done } = await run({ path: "questions.html", task, plans, isWrong });
    expect(done).toEqual(DONE);
  }, 30_000);

  it("do not stop a right plan because a later answer does not fit an earlier question", async () => {
    const plans: Turn[] = [[click("Start"), yes, no, no], "done"];
    const fits: Record<string, string> = {
      "first visit": "Yes",
      insurance: "No",
      newsletter: "No",
    };
    const { planner, done } = await run({
      path: "questions.html?how=auto",
      task,
      plans,
      isWrong: (target, text) =>
        Object.entries(fits).some(([topic, answer]) => text.includes(topic) && target !== answer),
    });
    expect(done).toEqual(DONE);
    expect(planner.requests).toHaveLength(2);
  }, 30_000);
});
