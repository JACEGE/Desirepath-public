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
const design = (text: string): Wanted => ({ kind: "select", target: "Design", text });

async function learnThenRepeat(task: string, step: Wanted, later = task) {
  const asked: StepCheckRequest[] = [];
  const stepChecker: StepChecker = { check: async (req) => (asked.push(req), []) };
  const steps = [step, click("Continue")];
  const first = await learn(h, { task, steps, content: {} }, { path });
  expect(first.result.success).toBe(true);
  const known = { task: later, store: first.store, content: {} };
  const second = await repeat(h, known, { path, stepChecker });
  return {
    first: first.done,
    second: second.done,
    success: second.result.success,
    asked: asked.length,
    notKept: first.result.metrics.repeat.notKept,
  };
}

describe("a repeat", () => {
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
    [
      "Send a gift card for a wedding, gold",
      design("Wedding (gold)"),
      "Wedding (gold) |  | Best wishes | ",
    ],
  ])("types again what the task gives in another form: %s", async (task, step, sent) => {
    const run = await learnThenRepeat(task, step);
    expect(run).toEqual({ first: [sent], second: [sent], success: true, asked: 0 });
    expect(run.notKept).toBeUndefined();
  });

  it("does not type what another task asked for that only differs in a sign", async () => {
    const step = fill("Delivery date (MM/DD/YYYY)", "5/12/2026");
    const later = "Send a gift card on 5.12.2026";
    const run = await learnThenRepeat("Send a gift card on 5/12/2026", step, later);
    expect(run).toMatchObject({ second: [], success: false, notKept: undefined });
  });

  it("does not take a number that counts something else for its own", async () => {
    const run = await learnThenRepeat(
      "Send 2 gift cards, the next free design",
      design("Design 2"),
    );
    expect(run).toMatchObject({ second: [], success: false });
  });

  it.each<[string, string, Wanted]>([
    [
      "words of the planner's own",
      "a friendly message",
      fill("Message", "All the best to both of you"),
    ],
    ["a choice the task only describes", "a design for a marriage", design("Wedding (gold)")],
    ["a number that only the page gave", "the code of the day", fill("Code", "4711")],
    ["what was only taken out", "no message", fill("Message", "")],
  ])("never types %s: next time it may be something else", async (_, what, step) => {
    const run = await learnThenRepeat(`Send a gift card with ${what}`, step);
    expect(run.first).toHaveLength(1);
    expect(run).toMatchObject({ second: [], success: false, asked: 0 });
    expect(run.notKept).toBe("it typed something a repeat must not type");
  });
});
