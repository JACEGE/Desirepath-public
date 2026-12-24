import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import type { PartChecker } from "@desirepath/core";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import type { AgentDeps } from "./AgentDeps.js";
import { type Harness, startHarness } from "./testing/harness.js";
import {
  WORKSPACE_PLAN,
  WORKSPACE_TASK,
  workspaceChecker,
  published,
  workspaceVision,
} from "./testing/nestedWorkspace.js";
import { nameGrounder, scriptedPlanner } from "./testing/scriptedPlan.js";
import { throwingDeps } from "./testing/throwingDeps.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

async function open(): Promise<Page> {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/nested-workspace.html`);
  return page;
}

const run = (page: Page, store: SqliteGraphStore, deps: Partial<AgentDeps> = {}) =>
  new Agent(
    page,
    {},
    {
      ...throwingDeps(),
      vision: workspaceVision(page),
      confirm: async () => true,
      store,
      ...deps,
    },
  ).run(WORKSPACE_TASK);

/** The claim is accepted for a text of the page and steps, two of which only pixels show. */
async function learn(store: SqliteGraphStore): Promise<void> {
  const page = await open();
  const proof = [
    { part: "add a connection named Acme Labs", shownBy: "Connection saved: Acme Labs" },
    { part: "everything else", shownBy: "steps 1-11" },
  ];
  const planner = scriptedPlanner([...WORKSPACE_PLAN, { proof }]);
  const learned = await run(page, store, { planner, grounder: nameGrounder() });
  expect(learned).toMatchObject({ success: true, steps: 11 });
  expect(await published(page)).toBe(true);
}

const routesOf = (store: SqliteGraphStore) =>
  store
    .loadGraph()
    .allGoalRoutes()
    .map(({ route }) => route);

const isVisual = (key: string) => key.includes("xy=");

/** What earlier versions stored: the route without the clicks whose effect only pixels show. */
async function dropPixelSteps(store: SqliteGraphStore): Promise<void> {
  const goal = store.loadGraph().allGoalRoutes()[0]?.goal ?? "";
  for (const route of routesOf(store)) {
    await store.forgetGoalRoute(goal, route);
    const steps = route.steps.filter((key) => !isVisual(key));
    await store.recordGoalRoute(goal, { ...route, steps });
  }
}

describe("replaying clicks whose effect only pixels show", () => {
  it("keeps them in the route and reaches the goal without a planner", async () => {
    const store = new SqliteGraphStore(":memory:");
    await learn(store);
    const page = await open();
    const partChecker = workspaceChecker();
    const replayed = await run(page, store, { partChecker });
    expect(replayed).toMatchObject({ reason: "goal reached (replay)", success: true, llmCalls: 0 });
    expect(await published(page)).toBe(true);
    expect(routesOf(store)[0]?.steps.filter(isVisual)).toHaveLength(2);
    expect(partChecker.requests).toHaveLength(1);
    // What the drawing says now can speak for the goal or against it.
    expect(partChecker.requests[0]?.page.text).toContain("Published");
    store.close();
  }, 60_000);

  it.each<[string, () => PartChecker | undefined]>([
    ["checked part by part", workspaceChecker],
    ["that nobody can check", () => undefined],
  ])(
    "does not claim the goal for a stored route without them, %s",
    async (_, checker) => {
      const store = new SqliteGraphStore(":memory:");
      await learn(store);
      await dropPixelSteps(store);
      const page = await open();
      const replayed = await run(page, store, { partChecker: checker() });
      expect(replayed).toMatchObject({ success: false, steps: 9 });
      expect(await published(page)).toBe(false);
      // Nor is it tried again.
      expect(routesOf(store)).toEqual([]);
      store.close();
    },
    60_000,
  );

  it("hands over at a click that does nothing this time", async () => {
    const store = new SqliteGraphStore(":memory:");
    await learn(store);
    const page = await open();
    await page.evaluate(
      `document.addEventListener("click", (e) => e.target.localName === "terms-box" && e.stopPropagation(), true)`,
    );
    const planner = scriptedPlanner([[]]);
    const partChecker = workspaceChecker();
    const replayed = await run(page, store, {
      planner,
      grounder: nameGrounder(),
      partChecker,
    });
    expect(replayed.success).toBe(false);
    expect(planner.requests[0]?.history.at(-1)).toMatchObject({
      label: "Accept terms",
      outcome: "no visible change",
    });
    expect(await page.evaluate("window.__state.published")).toBe(false);
    expect(partChecker.requests).toHaveLength(0);
    store.close();
  }, 60_000);

  it("hands over when the check fails, and keeps the route", async () => {
    const store = new SqliteGraphStore(":memory:");
    await learn(store);
    const page = await open();
    const partChecker: PartChecker = { check: async () => Promise.reject(new Error("down")) };
    expect(await run(page, store, { partChecker })).toMatchObject({ success: false });
    expect(routesOf(store)).toHaveLength(1);
    store.close();
  }, 60_000);
});
