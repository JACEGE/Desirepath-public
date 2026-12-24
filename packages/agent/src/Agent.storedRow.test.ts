import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Transition, transitionKey } from "@desirepath/core";
import { SqliteGraphStore } from "@desirepath/memory";
import { click, forSale, learn, repeat, sheets, shop } from "./testing/changingPage.js";
import { type Harness, startHarness } from "./testing/harness.js";
import type { Wanted } from "./testing/scriptedPlan.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

describe("what is stored of a row", () => {
  it("is no text of it, and the same for another user of the same page", async () => {
    const task = "Approve my own time sheet";
    const as = (member: string) => ({ variables: { member } });
    const sheetOf = (member: string) => sheets(`${member}, night shift`, "Carla, day shift");
    const { store } = await learn(
      h,
      { task, steps: [click("Approve")], content: sheetOf("Ada Byron") },
      as("Ada Byron"),
    );
    const stored = JSON.stringify(store.loadGraph().allTransitions());
    expect(stored).toContain("rowHash");
    for (const word of ["night", "shift", "Ada", "Byron"]) expect(stored).not.toContain(word);
    const known = { task, store, content: sheetOf("Grace Hopper") };
    expect(await repeat(h, known, as("Grace Hopper"))).toMatchObject({
      result: { success: true, llmCalls: 0 },
      done: ["Approve: Grace Hopper, night shift"],
    });
    store.close();
  });
});

describe("what is stored of the address", () => {
  it("is the same for another user whose own name stands in it", async () => {
    const task = "Approve the time sheet";
    const content = sheets("Night shift");
    const as = (member: string) => ({
      path: `rows.html#/members/${member}`,
      variables: { member },
    });
    const { store } = await learn(h, { task, steps: [click("Approve")], content }, as("ada.byron"));
    expect(JSON.stringify(store.loadGraph().allTransitions())).toContain("pathHash");
    expect(await repeat(h, { task, store, content }, as("grace_hopper"))).toMatchObject({
      result: { success: true, llmCalls: 0 },
      done: ["Approve: Night shift"],
    });
    store.close();
  });
});

function withoutPlace(edge: Transition): Transition {
  if (!("target" in edge.action)) return edge;
  const { role, name, locator } = edge.action.target;
  const { pathHash: _, ...action } = edge.action;
  return { ...edge, action: { ...action, target: { role, name, locator } } };
}

async function asStoredBefore(store: SqliteGraphStore): Promise<SqliteGraphStore> {
  const graph = store.loadGraph();
  const old = new SqliteGraphStore(":memory:");
  const keys = new Map(
    graph.allTransitions().map((edge) => [transitionKey(edge), transitionKey(withoutPlace(edge))]),
  );
  for (const edge of graph.allTransitions()) await old.upsertTransition(withoutPlace(edge));
  for (const { goal, route } of graph.allGoalRoutes()) {
    await old.recordGoalRoute(goal, {
      ...route,
      steps: route.steps.map((key) => keys.get(key) ?? key),
    });
  }
  return old;
}

describe("a route from an older database", () => {
  it.each([
    ["several equal controls", "Add to cart", shop([forSale("Blue Mug"), forSale("Red Mug")])],
    ["a control in a row", "Approve", sheets("Ben, week 2, 38 hours")],
  ])("hands over where it does not tell the row: %s", async (_, press, content) => {
    const task = `${press} the first`;
    const { store, done } = await learn(h, { task, steps: [click(press)], content });
    expect(done).toHaveLength(1);
    expect(await repeat(h, { task, store, content })).toMatchObject({ done });
    const old = await asStoredBefore(store);
    expect(await repeat(h, { task, store: old, content })).toMatchObject({
      result: { success: false },
      done: [],
    });
  });

  it("still repeats where every control is the only one of its name", async () => {
    const task = "Transfer 50 euros to Anna";
    const steps: Wanted[] = [
      { kind: "fill", target: "Recipient", text: "Anna" },
      { kind: "fill", target: "Amount", text: "50" },
      click("Transfer"),
    ];
    const form = { path: "transfer.html" };
    const { store, done } = await learn(h, { task, steps, content: {} }, form);
    const known = { task, store: await asStoredBefore(store), content: {} };
    expect(await repeat(h, known, form)).toMatchObject({
      result: { success: true, llmCalls: 0 },
      done,
    });
  });
});
