import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { StepCheckRequest, StepChecker } from "@desirepath/core";
import { click, learn, repeat } from "./testing/changingPage.js";
import { type Harness, startHarness } from "./testing/harness.js";
import type { Wanted } from "./testing/scriptedPlan.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const path = "gift-card.html";
const fill = (target: string, text: string): Wanted => ({ kind: "fill", target, text });
const WEDDING: Wanted = { kind: "select", target: "Design", text: "Wedding (gold)" };
const MESSAGE = fill("Message", "All the best to both of you");

function answering(objects: boolean) {
  const requests: StepCheckRequest[] = [];
  const stepChecker: StepChecker = {
    check: async (req) => {
      requests.push(req);
      return objects ? req.steps.map((step) => ({ step, concern: "differs" })) : [];
    },
  };
  return { stepChecker, asked: () => requests.map((r) => r.steps.map((s) => s.text)) };
}

async function learnThenRepeat(
  lesson: { task: string; steps: Wanted[] },
  checker?: StepChecker,
  now = path,
) {
  const { task } = lesson;
  const steps = [...lesson.steps, click("Continue")];
  const first = await learn(h, { task, steps, content: {} }, { path });
  expect(first.result.success).toBe(true);
  const known = { task, store: first.store, content: {} };
  const second = await repeat(h, known, { path: now, stepChecker: checker });
  return { first: first.done, second: second.done, success: second.result.success };
}

describe("a text the task gives in another form", () => {
  it.each<[string, Wanted, string]>([
    [
      "Send a gift card on 24 December 2026",
      fill("Delivery date (MM/DD/YYYY)", "12/24/2026"),
      "Birthday | 12/24/2026 | Best wishes | ",
    ],
    [
      "Send the gift card with code AB-12 34",
      fill("Code", "ab1234"),
      "Birthday |  | Best wishes | ab1234",
    ],
    ["Send a gift card with an empty message", fill("Message", ""), "Birthday |  |  | "],
  ])("is typed again without a question: %s", async (task, step, sent) => {
    const { stepChecker, asked } = answering(true);
    const run = await learnThenRepeat({ task, steps: [step] }, stepChecker);
    expect(run).toEqual({ first: [sent], second: [sent], success: true });
    expect(asked()).toEqual([]);
  });
});

describe("a text the planner chose itself", () => {
  const task = "Send a gift card for a marriage, with a friendly message";
  const steps = [WEDDING, MESSAGE];

  it("is used again once the step checker agrees that it does what the task asks", async () => {
    const { stepChecker, asked } = answering(false);
    const run = await learnThenRepeat({ task, steps }, stepChecker);
    const sent = `Wedding (gold) |  | ${MESSAGE.text} | `;
    expect(run).toEqual({ first: [sent], second: [sent], success: true });
    expect(asked()).toEqual([[WEDDING.text], [MESSAGE.text]]);
  });

  it.each<[string, StepChecker | undefined]>([
    ["the step checker objects", answering(true).stepChecker],
    ["there is nobody to ask", undefined],
  ])("is handed over when %s", async (_, checker) => {
    const { second, success } = await learnThenRepeat({ task, steps }, checker);
    expect({ second, success }).toEqual({ second: [], success: false });
  });
});

describe("a text that is not kept", () => {
  it.each<[string, string, Wanted]>([
    ["a number that only the page gave", "the code of the day", fill("Code", "4711")],
    [
      "a password the planner made up",
      "a password",
      fill("Password to open it with", "open sesame"),
    ],
  ])("%s is not typed again", async (_, what, step) => {
    const lesson = { task: `Send a gift card with ${what}`, steps: [step] };
    const { stepChecker, asked } = answering(false);
    const { first, second, success } = await learnThenRepeat(
      lesson,
      stepChecker,
      `${path}?today=4712`,
    );
    expect(first).toHaveLength(1);
    expect({ second, success, asked: asked() }).toEqual({ second: [], success: false, asked: [] });
  });
});
