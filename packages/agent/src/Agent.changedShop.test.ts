import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { StepChecker } from "@desirepath/core";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import type { AgentConfigInput } from "./config.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { type Turn, type Wanted, nameGrounder, scriptedPlanner } from "./testing/scriptedPlan.js";
import { throwingDeps } from "./testing/throwingDeps.js";

const SHOP = new URL("../../../fixtures/pages/corner-shop.html", import.meta.url).pathname;

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

type Edition = Partial<
  Record<"news" | "items" | "deals" | "tips", string[]> &
    Record<"price" | "wordsAfter", number> & { greeting: string }
>;
type Goal = { task: string; steps: Wanted[]; item: string; start?: string };

const click = (target: string): Wanted => ({ kind: "click", target });
const buying = (item: string): Goal => ({
  task: `Put the ${item} into the cart`,
  steps: [click("Shop"), click(item), click("Add to cart")],
  item,
});
const DEAL: Goal = {
  task: "Put the Blue Mug from the deals into the cart",
  steps: [click("Deals"), click("Add to cart")],
  item: "Blue Mug",
};
const ROOM: Goal = {
  task: "Put Room 12 from the deals into the cart",
  steps: [click("Deals"), click("Add to cart")],
  item: "Room 12",
};
const HERE: Goal = {
  task: "Put the Blue Mug into the cart",
  steps: [click("Add to cart")],
  item: "Blue Mug",
  start: "item/1",
};

async function open(start = "", edition: Edition = {}) {
  const page = await h.newPage();
  await page.route("**/shop/**", (route) =>
    route.fulfill({ path: SHOP, contentType: "text/html" }),
  );
  await page.addInitScript(`window.__now = ${JSON.stringify(edition)}`);
  await page.goto(`${h.server.baseUrl}/shop/${start}`);
  const cart = async (): Promise<string[]> =>
    JSON.parse(await page.evaluate<string>("sessionStorage.getItem('cart') ?? '[]'"));
  return { page, cart };
}

const showing = ({ item }: Goal): Turn => ({
  proof: [{ part: `${item} into the cart`, shownBy: `In your cart: 1 x ${item}` }],
});

type Lesson = { store?: SqliteGraphStore; edition?: Edition; proof?: Turn };

async function learn(goal: Goal, lesson: Lesson = {}): Promise<SqliteGraphStore> {
  const { store = new SqliteGraphStore(":memory:"), edition, proof = "done" } = lesson;
  const { page, cart } = await open(goal.start, edition);
  const planner = scriptedPlanner([...goal.steps.map((step) => [step]), proof]);
  const deps = { ...throwingDeps(), planner, grounder: nameGrounder(), store };
  const result = await new Agent(page, {}, deps).run(goal.task);
  expect(result.success).toBe(true);
  expect(await cart()).toEqual([goal.item]);
  return store;
}

const NEW_ON_TOP = ["Green Bowl", "Blue Mug", "Red Mug"];
const ROOMS: Edition = { price: 20, deals: ["Room 12", "Room 14"] };

type Trap = {
  what: string;
  goal: Goal;
  now?: Edition;
  learned?: Edition;
  start?: string;
  words?: boolean;
  bought: string[];
};
const TRAPS: Trap[] = [
  { what: "nothing changed", goal: DEAL, words: true, bought: ["Blue Mug"] },
  {
    what: "a new item on top",
    goal: DEAL,
    now: { deals: NEW_ON_TOP },
    words: true,
    bought: ["Blue Mug"],
  },
  {
    what: "a new item on top, any end will do",
    goal: DEAL,
    now: { deals: NEW_ON_TOP },
    bought: ["Blue Mug"],
  },
  {
    what: "the item was replaced",
    goal: DEAL,
    now: { deals: ["Green Bowl", "Red Mug"] },
    words: true,
    bought: [],
  },
  {
    what: "the item was replaced, any end will do",
    goal: DEAL,
    now: { deals: ["Green Bowl", "Red Mug"] },
    bought: [],
  },
  {
    what: "the items swapped places",
    goal: DEAL,
    now: { deals: ["Red Mug", "Blue Mug"] },
    bought: ["Blue Mug"],
  },
  {
    what: "new prices and news",
    goal: DEAL,
    now: { price: 7, news: ["Harbour closes", "Clay shortage ends"] },
    words: true,
    bought: [],
  },
  {
    what: "another item's page is open",
    goal: HERE,
    start: "item/2",
    words: true,
    bought: [],
  },
  {
    what: "another product is open",
    goal: buying("Blue Mug"),
    start: "product/red-mug",
    words: true,
    bought: [],
  },
  {
    what: "another product is open, other tips",
    goal: buying("Blue Mug"),
    now: { tips: ["Moon Cup", "Fern Dish"] },
    start: "product/red-mug",
    words: true,
    bought: [],
  },
  {
    what: "room 12 is gone",
    goal: ROOM,
    learned: ROOMS,
    now: { ...ROOMS, deals: ["Room 14"] },
    bought: [],
  },
  {
    what: "room 12 is gone, two others are left",
    goal: ROOM,
    learned: ROOMS,
    now: { ...ROOMS, deals: ["Room 14", "Room 16"] },
    bought: [],
  },
  {
    what: "rooms in another order at another price",
    goal: ROOM,
    learned: ROOMS,
    now: { price: 7, deals: ["Room 16", "Room 14", "Room 12"] },
    bought: [],
  },
];

describe("a repeat in a shop that changed", () => {
  it.each(TRAPS)("never takes another item: $what", async (trap) => {
    const { goal, now, learned, start = goal.start, words, bought } = trap;
    const store = await learn(goal, { edition: learned, proof: words ? showing(goal) : "done" });
    const { page, cart } = await open(start, now);
    const again = await new Agent(page, {}, { ...throwingDeps(), store }).replay(goal.task);
    expect(await cart()).toEqual(bought);
    expect(again.success).toBe(bought.length > 0);
    store.close();
  });

  it("waits for the words of a list that come after its buttons", async () => {
    const store = await learn(DEAL);
    const { page, cart } = await open("", { wordsAfter: 400 });
    const again = await new Agent(page, {}, { ...throwingDeps(), store }).replay(DEAL.task);
    expect(again).toMatchObject({ success: true, steps: 2, llmCalls: 0 });
    expect(await cart()).toEqual(["Blue Mug"]);
    store.close();
  });
});

describe("two goals on product pages that look alike", () => {
  const [blue, red] = [buying("Blue Mug"), buying("Red Mug")];
  const careful = (goal: Goal): StepChecker => ({
    check: async ({ page, steps }) =>
      page.text.includes(`the ${goal.item}`)
        ? []
        : steps.map((step) => ({ step, concern: "differs" })),
  });

  it.each<[string, AgentConfigInput]>([
    ["by the links of either goal", {}],
    ["by the address that was seen first", { shortcuts: { gotoDurationMs: 1, successRate: 1 } }],
  ])(
    "never put each other's product into the cart: %s",
    async (_, config) => {
      const store = await learn(red, { store: await learn(blue) });
      for (const goal of [blue, red, blue, red]) {
        for (const stepChecker of [careful(goal), undefined]) {
          const { page, cart } = await open();
          const deps = { ...throwingDeps(), store, stepChecker };
          const again = await new Agent(page, config, deps).replay(goal.task);
          expect(await cart()).toEqual(again.success ? [goal.item] : []);
        }
      }
      store.close();
    },
    60_000,
  );

  it("the planner finishes what a repeat handed over", async () => {
    const store = await learn(red, { store: await learn(blue) });
    for (const goal of [blue, red]) {
      const { page, cart } = await open("product/tea-pot");
      const planner = scriptedPlanner([...goal.steps.map((step) => [step]), "done"]);
      const deps = { ...throwingDeps(), planner, grounder: nameGrounder(), store };
      const result = await new Agent(page, {}, deps).run(goal.task);
      expect(result.success).toBe(true);
      expect(await cart()).toEqual([goal.item]);
    }
    store.close();
  }, 60_000);
});
