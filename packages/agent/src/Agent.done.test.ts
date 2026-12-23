import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import type { RunResult } from "./RunResult.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { type Turn, type Wanted, nameGrounder, scriptedPlanner } from "./testing/scriptedPlan.js";
import { throwingDeps } from "./testing/throwingDeps.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

async function open(path: string): Promise<Page> {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/${path}`);
  return page;
}

function planDeps(...turns: Turn[]) {
  return { ...throwingDeps(), planner: scriptedPlanner(turns), grounder: nameGrounder() };
}

const click = (target: string): Wanted => ({ kind: "click", target });
const names = (result: RunResult) =>
  result.transitions.map(({ action }) => ("target" in action ? action.target.name : action.kind));

describe("a claim of done needs evidence", () => {
  const TASK = "Open the notes page and write: hello";
  const write = (target: string): Wanted => ({ kind: "fill", target, text: "hello" });
  const BACK: Wanted = { kind: "back", target: "Advanced notes" };
  /** Leaves the wrong page, does not find the right one, and settles for the wrong one after all. */
  const WRONG: Turn[] = [
    [click("Advanced notes")],
    [BACK, click("Notes page")],
    [click("Advanced notes"), write("Message")],
    {
      proof: [
        { part: "open the notes page", shownBy: "Advanced notes" },
        { part: "write hello", shownBy: 'filled "Message" with "hello"' },
      ],
    },
  ];

  it("asks again when the run ends on a page it left as wrong, and goes on from there", async () => {
    const page = await open("notes.html");
    const deps = planDeps(...WRONG, [BACK, click("Tools"), click("Notes page"), write("Note")], {
      proof: [
        { part: "open the notes page", shownBy: "Notes page" },
        { part: "write: hello", shownBy: 'filled textbox "Note" with "hello"' },
      ],
    });
    const store = new SqliteGraphStore(":memory:");
    const first = await new Agent(page, {}, { ...deps, store }).run(TASK);
    expect(first).toMatchObject({ success: true, reason: "goal reached" });
    expect(deps.planner.requests[4]?.doubts?.join(" ")).toContain("Notes page");
    expect(page.url()).toMatch(/#\/notes$/);
    store.close();
  });

  it("never replays a claim that stayed doubtful", async () => {
    const store = new SqliteGraphStore(":memory:");
    const deps = planDeps(...WRONG);
    const first = await new Agent(await open("notes.html"), {}, { ...deps, store }).run(TASK);
    expect(first.success).toBe(true);

    const again = await new Agent(await open("notes.html"), {}, { ...throwingDeps(), store });
    expect(await again.replay(TASK)).toMatchObject({ success: false, steps: 0 });
    store.close();
  });

  it("does not claim success when nothing on the page or in the steps shows it", async () => {
    const deps = planDeps([click("Tools")], {
      proof: [{ part: "write hello", shownBy: "Note saved" }],
    });
    const page = await open("notes.html");
    const result = await new Agent(page, { dbPath: ":memory:" }, deps).run(TASK);
    expect(result).toMatchObject({ success: false, steps: 1, llmCalls: 3 });
    expect(result.reason).toContain("Note saved");
  });
});

describe("a replay does everything the goal needs", () => {
  const TASK = "Add the Blue Mug to the cart and open the cart";
  const BUY: Turn = [click("Blue Mug"), click("Add to cart"), click("Cart")];
  const IN_CART: Turn = { proof: [{ part: "the mug is in the cart", shownBy: "1 x Blue Mug" }] };
  const cart = (page: Page) => page.locator("main p").innerText();
  /** Makes a goto look cheaper than any click. */
  const shortcuts = { shortcuts: { gotoDurationMs: 1, successRate: 1 } };

  it("takes no shortcut past a step that changed something", async () => {
    const store = new SqliteGraphStore(":memory:");
    const deps = { ...planDeps(BUY, IN_CART), store };
    await new Agent(await open("mug-shop.html"), shortcuts, deps).run(TASK);

    const page = await open("mug-shop.html");
    const second = await new Agent(page, shortcuts, { ...throwingDeps(), store }).run(TASK);
    expect(second).toMatchObject({ success: true, llmCalls: 0 });
    expect(names(second).slice(-2)).toEqual(["Add to cart", "Cart"]);
    expect(await cart(page)).toBe("1 x Blue Mug");
    store.close();
  });

  for (const [learnt, replayed] of [
    ["mug-shop.html?slow=400", "mug-shop.html"],
    ["mug-shop.html", "mug-shop.html?slow=400"],
  ] as const) {
    it(`replays without a model when learnt on ${learnt} and run on ${replayed}`, async () => {
      const store = new SqliteGraphStore(":memory:");
      const deps = { ...planDeps(BUY, IN_CART), store };
      const first = await new Agent(await open(learnt), {}, deps).run(TASK);
      expect(first).toMatchObject({ success: true, steps: 3 });

      const page = await open(replayed);
      const second = await new Agent(page, {}, { ...throwingDeps(), store }).run(TASK);
      expect(second).toMatchObject({ success: true, steps: 3, llmCalls: 0 });
      expect(await cart(page)).toBe("1 x Blue Mug");
      store.close();
    });
  }

  it("hands an outdated route over with what it did, and replaces it", async () => {
    const store = new SqliteGraphStore(":memory:");
    await new Agent(await open("mug-shop.html"), {}, { ...planDeps(BUY, IN_CART), store }).run(
      TASK,
    );

    // The shop now refuses the item: the cart page has the same controls, but the mug is not in it.
    const broken = async () => {
      const page = await open("mug-shop.html");
      await page.evaluate("Storage.prototype.setItem = () => {}");
      return page;
    };
    const EMPTY: Turn = { proof: [{ part: "cart", shownBy: "is empty" }] };
    const deps = planDeps(EMPTY);
    const healed = await new Agent(await broken(), {}, { ...deps, store }).run(TASK);
    expect(healed).toMatchObject({ success: true, steps: 3, llmCalls: 1 });
    expect(deps.planner.requests[0]?.history.map((e) => e.name)).toEqual([
      "Blue Mug",
      "Add to cart",
      "Cart",
    ]);
    const third = await new Agent(await broken(), {}, { ...throwingDeps(), store }).run(TASK);
    expect(third).toMatchObject({ success: true, steps: 3, llmCalls: 0 });
    store.close();
  });

  it("asks the caller's isDone before it reports success", async () => {
    const store = new SqliteGraphStore(":memory:");
    await new Agent(await open("mug-shop.html"), {}, { ...planDeps(BUY, IN_CART), store }).run(
      TASK,
    );
    const deps = { ...throwingDeps(), store, isDone: async () => false };
    const again = await new Agent(await open("mug-shop.html"), {}, deps).replay(TASK);
    expect(again).toMatchObject({ success: false, steps: 3 });
    store.close();
  });
});
