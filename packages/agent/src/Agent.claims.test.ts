import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { setTimeout as sleep } from "node:timers/promises";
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

async function open(query = ""): Promise<Page> {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/desk.html${query}`);
  return page;
}

const click = (target: string): Wanted => ({ kind: "click", target });
const claim = (...parts: [part: string, shownBy: string][]): Turn => ({
  proof: parts.map(([part, shownBy]) => ({ part, shownBy })),
});

/** `thinkMs`: a real planner takes a moment, in which the page goes on. */
async function run(
  task: string,
  page: Page,
  turns: Turn[],
  { store, thinkMs = 0 }: { store?: SqliteGraphStore; thinkMs?: number } = {},
) {
  const scripted = scriptedPlanner(turns);
  const planner: typeof scripted = {
    requests: scripted.requests,
    plan: async (req, signal) => {
      await sleep(thinkMs);
      return scripted.plan(req, signal);
    },
  };
  const confirm = async () => true;
  const deps = {
    ...throwingDeps(),
    planner,
    grounder: nameGrounder(),
    confirm,
    ...(store && { store }),
  };
  const result = await new Agent(page, { dbPath: ":memory:" }, deps).run(task);
  return { result, planner };
}

const TICKET = "Kim looks after the broken lamp and has already started";
const TAKEN: [string, string] = ["Kim looks after the broken lamp", "Assignee: Kim"];
const LAZY: Turn[] = [[click("Broken lamp"), click("Give to Kim")], claim(TAKEN)];

describe("a claim of done is held against the page", () => {
  it("makes the planner do the part it had forgotten", async () => {
    const page = await open();
    const { result, planner } = await run(TICKET, page, [
      ...LAZY,
      [click("Begin work")],
      claim(TAKEN, ["has already started", "State: Under way"]),
    ]);
    expect(result).toMatchObject({ success: true, steps: 3, llmCalls: 4 });
    expect(planner.requests[2]?.doubts?.join()).toContain("has already started");
    expect(planner.requests[3]?.doubts).toEqual([]);
    expect(await page.locator("#state").innerText()).toBe("State: Under way");
  });

  it("ends without success when the planner insists, and stores nothing", async () => {
    const store = new SqliteGraphStore(":memory:");
    const { result } = await run(
      TICKET,
      await open(),
      [...LAZY, claim(TAKEN, ["has already started", "Under way"])],
      { store },
    );
    expect(result).toMatchObject({ success: false, steps: 2, llmCalls: 3 });
    expect(result.reason).toContain("has already started");
    expect(store.loadGraph().goalRoutes(TICKET)).toEqual([]);
    store.close();
  });

  it("does not take a question of the page for the deed", async () => {
    const page = await open();
    const { result, planner } = await run("Delete the ticket Broken lamp", page, [
      [click("Broken lamp"), click("Delete")],
      claim(["delete the ticket Broken lamp", "step 2"]),
      [click("Yes, delete")],
      claim(["delete the ticket Broken lamp", "No tickets left"]),
    ]);
    expect(planner.requests[2]?.doubts?.join()).toContain("dialog");
    expect(result).toMatchObject({ success: true, steps: 3 });
  });

  it("sees an error that comes after the planner looked", async () => {
    const asked = claim(["request a new lamp", "step 2"]);
    const turns: Turn[] = [[click("Order"), click("Request it")], asked];
    const failing = await run("Request a new lamp", await open("?fail"), turns, { thinkMs: 200 });
    expect(failing.result.success).toBe(false);
    expect(failing.result.reason).toContain("reports a problem");
    const fine = await run("Request a new lamp", await open(), turns, { thinkMs: 200 });
    expect(fine.result).toMatchObject({ success: true, llmCalls: 2 });
  });
});

describe("a sort is proved by its values", () => {
  const TASK = "Open the prices and sort them, cheapest first";
  const sorted = (values: string) => claim(["sort them, cheapest first", values]);
  const SORT: Turn[] = [
    [click("Prices"), click("Price")],
    sorted("$30.00, $12.00, $9.00"),
    [click("Price")],
    sorted("$9.00, $12.00, $30.00"),
  ];

  it("sends the planner back when they run the wrong way, and replays without a model", async () => {
    const store = new SqliteGraphStore(":memory:");
    const first = await run(TASK, await open(), SORT, { store });
    expect(first.planner.requests[2]?.doubts?.join()).toContain("is not the order");
    expect(first.result).toMatchObject({ success: true, steps: 3 });

    const page = await open();
    const again = await new Agent(page, {}, { ...throwingDeps(), store }).run(TASK);
    expect(again).toMatchObject({ success: true, llmCalls: 0 });
    expect(await page.locator("li").first().innerText()).toContain("$9.00");
    store.close();
  });

  it("does not claim a replay whose list ends up in another order", async () => {
    const store = new SqliteGraphStore(":memory:");
    await run(TASK, await open(), SORT, { store });
    // The same clicks and controls, but the site now sorts the other way round.
    const page = await open();
    await page.evaluate(
      "(() => { const s = Array.prototype.toSorted; Array.prototype.toSorted = function (f) { return s.call(this, (a, b) => f(b, a)); }; })()",
    );
    const again = await new Agent(page, {}, { ...throwingDeps(), store }).replay(TASK);
    expect(again).toMatchObject({ success: false, reason: expect.stringContaining("no longer") });
    store.close();
  });
});
