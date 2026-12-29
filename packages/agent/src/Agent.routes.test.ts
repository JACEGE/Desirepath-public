import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import type { Transition } from "@desirepath/core";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import type { AgentConfigInput } from "./config.js";
import type { RunResult } from "./RunResult.js";
import { type Harness, scriptedDeps, startHarness } from "./testing/harness.js";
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

const tab = (name: string) => ({ role: "tab", name });
function names(result: RunResult): string[] {
  return result.transitions.map((t) => {
    const a = t.action;
    if (a.kind === "goto") return `goto ${new URL(a.url).hash}`;
    return "target" in a ? a.target.name : a.kind;
  });
}

/** Wanders Home -> Products -> Home -> Account -> Orders for "open orders" (4 recorded steps). */
async function learnWandering(config: AgentConfigInput = {}) {
  const store = new SqliteGraphStore(":memory:");
  const wander = [tab("Products"), tab("Home"), tab("Account"), tab("Orders")];
  const deps = scriptedDeps(wander, "Track order");
  const first = await new Agent(await open("spa-tabs.html"), config, { ...deps, store }).run(
    "open orders",
  );
  return { store, first };
}

describe("M5 loop erasure (spa-tabs)", () => {
  it("replays Home -> Account -> Orders instead of the 4 recorded steps", async () => {
    const { store, first } = await learnWandering();
    expect(first.success).toBe(true);
    expect(names(first)).toEqual(["Products", "Home", "Account", "Orders"]);
    expect(first.metrics).toMatchObject({ steps: 4, recordedSteps: 4, savedSteps: 0 });

    const page = await open("spa-tabs.html");
    const historyBefore = Number(await page.evaluate("history.length"));
    const fake = throwingDeps();
    const second = await new Agent(page, {}, { ...fake, store }).run("open orders");
    expect(second).toMatchObject({ success: true, steps: 2, llmCalls: 0 });
    expect(names(second)).toEqual(["Account", "Orders"]);
    expect(fake.calls()).toBe(0);
    expect(page.url()).toMatch(/#\/orders$/);
    // exactly two pushState entries (Account, Orders): no Products/Home detour
    expect(await page.evaluate("history.length")).toBe(historyBefore + 2);
    expect(second.metrics).toMatchObject({
      replayedSteps: 2,
      recordedSteps: 4,
      savedSteps: 2,
      byRung: { graph: 2, ranker: 0, llm: 0, vision: 0 },
    });
    out(
      `loop erasure: recorded ${first.metrics.steps} steps/${first.metrics.durationMs}ms, ` +
        `replayed ${second.metrics.steps} steps/${second.metrics.durationMs}ms (saved ${second.metrics.savedMs}ms)`,
    );
    store.close();
  });

  it("reports the per-run rung while the stored edge keeps how it was first learned", async () => {
    const { store, first } = await learnWandering();
    const second = await new Agent(
      await open("spa-tabs.html"),
      {},
      { ...throwingDeps(), store },
    ).run("open orders");
    expect(second.transitions.map((t) => t.decidedBy)).toEqual(["graph", "graph"]);
    const start = first.transitions[0]?.from ?? fail();
    const stored = (await store.outgoing(start)).filter((t) => t.action.kind !== "goto");
    expect(stored.every((t) => t.decidedBy === "llm")).toBe(true);
    store.close();
  });
});

describe("M5 cheaper of two routes (spa-tabs)", () => {
  /** Learns Home -> Account -> Orders, then adds a direct Home -> Orders edge with the given stats. */
  async function withDirectEdge(stats: { hits: number; failures: number; ms: number }) {
    const store = new SqliteGraphStore(":memory:");
    const deps = scriptedDeps([tab("Account"), tab("Orders")], "Track order");
    const first = await new Agent(await open("spa-tabs.html"), {}, { ...deps, store }).run(
      "open orders",
    );
    const [toAccount, toOrders] = first.transitions;
    if (!toAccount || !toOrders) throw new Error("learning run too short");
    const direct: Transition = {
      ...toOrders,
      from: toAccount.from,
      cost: {
        medianDurationMs: stats.ms,
        successRate: stats.hits / (stats.hits + stats.failures),
      },
      stats: { hits: stats.hits, failures: stats.failures, lastSeen: new Date().toISOString() },
    };
    await store.upsertTransition(direct);
    return store;
  }

  it("takes the reliable long route over a flaky direct tab", async () => {
    const store = await withDirectEdge({ hits: 2, failures: 6, ms: 10 });
    const result = await new Agent(
      await open("spa-tabs.html"),
      {},
      { ...throwingDeps(), store },
    ).run("open orders");
    expect(names(result)).toEqual(["Account", "Orders"]);
    store.close();
  });

  it("takes the direct tab when it is reliable", async () => {
    const store = await withDirectEdge({ hits: 6, failures: 0, ms: 10 });
    const page = await open("spa-tabs.html");
    const result = await new Agent(page, {}, { ...throwingDeps(), store }).run("open orders");
    expect(names(result)).toEqual(["Orders"]);
    expect(result.success).toBe(true);
    store.close();
  });
});

describe("M5 goto shortcuts (spa-tabs hash routes)", () => {
  const shortcuts = { shortcuts: { gotoDurationMs: 20, successRate: 1 } };
  const long = [tab("Products"), tab("Account"), tab("Orders")];

  it("replays with one goto to #/orders when it is cheaper than three clicks", async () => {
    const store = new SqliteGraphStore(":memory:");
    const deps = scriptedDeps(long, "Track order");
    const first = await new Agent(await open("spa-tabs.html"), shortcuts, { ...deps, store }).run(
      "open orders",
    );
    expect(first.metrics.steps).toBe(3);
    const stored = store.loadGraph().allTransitions();
    expect(stored.map((t) => t.action.kind)).toEqual(["click", "click", "click"]);

    const page = await open("spa-tabs.html");
    const second = await new Agent(page, shortcuts, { ...throwingDeps(), store }).run(
      "open orders",
    );
    expect(names(second)).toEqual(["goto #/orders"]);
    expect(second).toMatchObject({ success: true, steps: 1, llmCalls: 0 });
    expect(await page.getByRole("button", { name: "Track order" }).isVisible()).toBe(true);
    // the goto that was taken is in the graph now, with what came of it
    const home = first.transitions[0]?.from ?? fail();
    const goto = (await store.outgoing(home)).find(
      (t) => t.action.kind === "goto" && t.action.url.endsWith("#/orders"),
    );
    expect(goto?.stats.hits).toBeGreaterThanOrEqual(1);
    store.close();
  });

  it("keeps clicking with the default shortcut prior (a goto is assumed to cost 1.5 s)", async () => {
    const store = new SqliteGraphStore(":memory:");
    await new Agent(
      await open("spa-tabs.html"),
      {},
      { ...scriptedDeps(long, "Track order"), store },
    ).run("open orders");
    const second = await new Agent(
      await open("spa-tabs.html"),
      {},
      { ...throwingDeps(), store },
    ).run("open orders");
    expect(names(second)).toEqual(["Products", "Account", "Orders"]);
    store.close();
  });
});

describe("M5 side-effect detour kept (list-filter)", () => {
  const cartVisible = (page: Page) => page.locator("#cart-view").isVisible();

  /**
   * Add to cart, open the cart, go back, open the cart again. "Cart (0)" and "Cart (1)" share a
   * fingerprint (digits -> #), so Add to cart is a SELF-LOOP: Dijkstra would skip it, and a naive
   * replay would open an empty cart. Back -> Cart is a side-effect-free loop that is erased.
   */
  it("replays Add to cart + open cart (2 of 4 steps), dropping only the pure detour", async () => {
    const store = new SqliteGraphStore(":memory:");
    const script = [
      { role: "button", name: "Add to cart" },
      { role: "button", name: "Cart (1)" },
      { role: "button", name: "Back to products" },
      { role: "button", name: "Cart (1)" },
    ];
    let visits = 0;
    const isDone = async (page: Page) => (await cartVisible(page)) && ++visits >= 2;
    const learn = { ...scriptedDeps(script, "never"), isDone, store };
    const first = await new Agent(await open("list-filter.html"), {}, learn).run("show cart");
    expect(first).toMatchObject({ success: true, steps: 4 });
    expect(first.transitions[0]).toMatchObject({ sideEffect: true });
    expect(first.transitions[0]?.from).toEqual(first.transitions[0]?.to);

    const page = await open("list-filter.html");
    const second = await new Agent(page, {}, { ...throwingDeps(), store }).run("show cart");
    expect(second).toMatchObject({ success: true, steps: 2, llmCalls: 0 });
    expect(names(second)).toEqual(["Add to cart", "Cart (1)"]);
    expect(await cartVisible(page)).toBe(true);
    expect(await page.evaluate("localStorage.getItem('cart')")).toBe("[1]");
    expect(second.metrics).toMatchObject({ recordedSteps: 4, savedSteps: 2 });
    store.close();
  });
});

function fail(): never {
  throw new Error("missing transition");
}

function out(line: string): void {
  process.stdout.write(`${line}\n`);
}
