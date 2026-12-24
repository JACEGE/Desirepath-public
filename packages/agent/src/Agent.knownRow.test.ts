import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { StepCheckRequest, StepChecker } from "@desirepath/core";
import {
  type Content,
  click,
  forSale,
  learn,
  repeat,
  sheets,
  shop,
} from "./testing/changingPage.js";
import { type Harness, startHarness } from "./testing/harness.js";
import type { Wanted } from "./testing/scriptedPlan.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

function answering(answer: "fits" | "differs" | "fails") {
  const requests: StepCheckRequest[] = [];
  const stepChecker: StepChecker = {
    check: async (req) => {
      requests.push(req);
      if (answer === "fails") throw new Error("no answer");
      return answer === "fits" ? [] : req.steps.map((step) => ({ step, concern: "differs" }));
    },
  };
  return { stepChecker, requests };
}

const COFFEE = [
  forSale("Coffee 500 g, 8.99 euros"),
  forSale("Coffee 250 g, 4.99 euros"),
  forSale("Tea, 3.99 euros"),
];
const LONG =
  "Gardening Today, printed magazine with the monthly seed calendar and the yearly index";
const pages = (drafts: string[]): Content => ({
  lists: [
    { heading: "Drafts", rows: drafts.map((text) => ({ text, buttons: ["Remove"] })) },
    { heading: "Published", rows: [{ text: "Summer sale", buttons: ["Remove"] }] },
  ],
  after: "{item} was removed",
});
const magazines = (homes: string[]): Content => ({
  lists: [
    {
      heading: "Subscriptions",
      rows: homes.map((home) => ({ text: `${LONG}, for ${home}`, buttons: ["Cancel"] })),
    },
  ],
  after: "The delivery ends this month",
});

describe("a repeat when the learned row is gone", () => {
  it.each([
    {
      what: "the big pack is sold out, a smaller one is left",
      task: "Put the big pack of coffee into the cart",
      press: "Add to cart",
      learned: shop(COFFEE),
      now: shop([{ text: "Coffee 500 g, sold out", links: ["Details"] }, ...COFFEE.slice(1)]),
    },
    {
      what: "the big pack was replaced by a smaller one",
      task: "Put the big pack of coffee into the cart",
      press: "Add to cart",
      learned: shop(COFFEE),
      now: shop([...COFFEE.slice(1), forSale("Coffee 100 g, 2.99 euros")]),
    },
    {
      what: "the only button is in another one's row now",
      task: "Approve Ben's time sheet",
      press: "Approve",
      learned: sheets("Ben, week 2, 38 hours"),
      now: sheets("Carla, week 3, 61 hours"),
    },
    {
      what: "its twin in another list is left",
      task: "Remove the draft of the page Summer sale",
      press: "Remove",
      learned: pages(["Summer sale", "Imprint"]),
      now: pages(["Imprint", "About us"]),
    },
    {
      what: "another row begins with the same 80 characters",
      task: "Cancel the magazine for the office",
      press: "Cancel",
      learned: magazines(["the office", "home"]),
      now: magazines(["home", "the library"]),
    },
  ])("hands over without a click: $what", async ({ task, press, learned, now }) => {
    const { store, done } = await learn(h, { task, steps: [click(press)], content: learned });
    expect(done).toHaveLength(1);
    const { stepChecker, requests } = answering("fits");
    const again = await repeat(h, { task, store, content: now }, { stepChecker });
    expect(again).toMatchObject({ result: { success: false, steps: 0 }, done: [] });
    expect(requests).toEqual([]);
    store.close();
  });

  it("does not transfer anything while another account is open", async () => {
    const task = "Transfer 50 euros to Anna from the household account";
    const steps: Wanted[] = [
      { kind: "fill", target: "Recipient", text: "Anna" },
      { kind: "fill", target: "Amount", text: "50" },
      click("Transfer"),
    ];
    const form = { path: "transfer.html" };
    const { store, done } = await learn(
      h,
      { task, steps, content: { account: "Household" } },
      form,
    );
    expect(done).toEqual(["50 to Anna from Household"]);
    const to = (account: string) => repeat(h, { task, store, content: { account } }, form);
    expect(await to("Business")).toMatchObject({ result: { success: false }, done: [] });
    expect(await to("Household")).toMatchObject({ result: { success: true }, done });
    store.close();
  });
});

describe("a repeat when the learned row is still there", () => {
  const task = "Put the Red Mug into the cart";
  const mugs = [forSale("Blue Mug, 12 euros"), forSale("Red Mug, 12 euros")];
  const RED = ["Add to cart: Red Mug, 12 euros"];

  it.each([
    ["nothing changed", shop(mugs)],
    ["other text", shop(mugs, "Good evening, 3 orders today")],
    ["other numbers", shop(mugs, "Good morning, 9 orders today")],
    [
      "another price in another row",
      shop([forSale("Blue Mug, 7 euros"), forSale("Red Mug, 12 euros")]),
    ],
    ["the other order", shop(mugs.toReversed())],
  ])("takes it without a model: %s", async (_, now) => {
    const steps = [click("Add to cart - Red Mug")];
    const { store, done } = await learn(h, { task, steps, content: shop(mugs) });
    expect(done).toEqual(RED);
    const { stepChecker, requests } = answering("differs");
    const again = await repeat(h, { task, store, content: now }, { stepChecker });
    expect(again).toMatchObject({ result: { success: true, steps: 1, llmCalls: 0 }, done: RED });
    expect(requests).toEqual([]);
    store.close();
  });

  it("tells equal rows apart by the heading above them", async () => {
    const remove = "Remove the draft of the page Summer sale";
    const content = pages(["Summer sale", "Imprint"]);
    const { store } = await learn(h, { task: remove, steps: [click("Remove")], content });
    const again = await repeat(h, { task: remove, store, content });
    expect(again).toMatchObject({ result: { success: true }, done: ["Remove: Summer sale"] });
    store.close();
  });

  it("follows an equal link to the learned item only", async () => {
    const details = "Open the details of the Red Mug";
    const steps = [click("Details - Red Mug")];
    const { store, done } = await learn(h, { task: details, steps, content: shop(mugs) });
    expect(done).toEqual(["Details: Red Mug, 12 euros"]);
    const on = (rows: typeof mugs) => repeat(h, { task: details, store, content: shop(rows) });
    expect(await on(mugs.toReversed())).toMatchObject({
      result: { success: true, llmCalls: 0 },
      done,
    });
    const gone = await on([forSale("Blue Mug, 12 euros"), forSale("Tea Pot, 9 euros")]);
    expect(gone).toMatchObject({ result: { success: false }, done: [] });
    store.close();
  });
});

describe("a repeat when only numbers differ in the learned row", () => {
  const task = "Approve Ben's time sheet";
  const now = sheets("Ben, week 3, 41 hours");
  const learned = () =>
    learn(h, { task, steps: [click("Approve")], content: sheets("Ben, week 2, 38 hours") });

  it("asks once whether the step fits the task, with the row as it reads now", async () => {
    const { store } = await learned();
    const { stepChecker, requests } = answering("fits");
    const again = await repeat(h, { task, store, content: now }, { stepChecker });
    expect(again).toMatchObject({
      result: { success: true, steps: 1, llmCalls: 0 },
      done: ["Approve: Ben, week 3, 41 hours"],
    });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      task,
      next: true,
      steps: [{ kind: "click", target: "Approve (Ben, week 3, 41 hours)" }],
    });
    store.close();
  });

  it.each([
    ["the check objects", answering("differs").stepChecker],
    ["the check fails", answering("fails").stepChecker],
    ["nobody can check", undefined],
  ])("hands over without a click when %s", async (_, stepChecker) => {
    const { store } = await learned();
    const again = await repeat(h, { task, store, content: now }, { stepChecker });
    expect(again).toMatchObject({ result: { success: false, steps: 0 }, done: [] });
    store.close();
  });
});
