import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { runScripted } from "./testing/scriptAnswers.js";
import type { Turn, Wanted } from "./testing/scriptedPlan.js";
import { throwingDeps } from "./testing/throwingDeps.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const variables = { mail: "me@example.com" };
const task = "order the sample";
const order: Wanted = { kind: "click", target: "Order" };
const waitFor = (text?: string): Wanted => ({
  kind: "wait",
  target: text ?? "the page to settle",
  ...(text === undefined ? {} : { text }),
});

/** Nothing tells that the page is at work: "Order" shows `html` only `ms` later. */
async function slowPage(html: string, ms = 1500): Promise<Page> {
  const page = await h.newPage();
  await page.route("http://shop.test/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<h1>Shop</h1><button id="order">Order</button><p id="out">Ready</p><script>
        document.getElementById("order").onclick = () =>
          setTimeout(() => (document.getElementById("out").innerHTML = ${JSON.stringify(html)}), ${ms});
        </script>`,
    }),
  );
  await page.goto("http://shop.test/");
  return page;
}

const run = (page: Page, plans: Turn[], store?: SqliteGraphStore) =>
  runScripted({
    page,
    plans,
    answers: [],
    task,
    config: { variables },
    ...(store && { deps: { store } }),
  });

describe("waiting as a planned step", () => {
  it("goes on when the text is there, and is replayed without a model or a value on disk", async () => {
    const store = new SqliteGraphStore(":memory:");
    const thanks =
      "Sent to me@example.com <button onclick=\"this.textContent='Closed'\">Close</button>";
    const close: Wanted = { kind: "click", target: "Close" };
    const { result, planner } = await run(
      await slowPage(thanks),
      [[order], [waitFor("sent to %mail%"), close], "done"],
      store,
    );
    expect(result).toMatchObject({ success: true, steps: 3, llmCalls: 3 });
    expect(planner.requests.at(-1)?.history[1]).toMatchObject({
      kind: "wait",
      name: "sent to %mail%",
      outcome: "state changed",
    });
    const stored = JSON.stringify(store.loadGraph().allTransitions());
    expect(stored).toContain("sent to %mail%");
    expect(stored).not.toContain("example.com");

    const page = await slowPage(thanks);
    const replay = new Agent(page, { variables }, { ...throwingDeps(), store });
    expect(await replay.run(task)).toMatchObject({ success: true, llmCalls: 0 });
    expect(await page.textContent("#out")).toContain("Closed");
    store.close();
  }, 40_000);

  it("finds an element by its name", async () => {
    const page = await slowPage(`<input aria-label="Voucher code">`);
    const { result } = await run(page, [[order], [waitFor("Voucher code")], "done"]);
    expect(result).toMatchObject({ success: true, steps: 2 });
  }, 30_000);

  it("says soon that something else came than was waited for", async () => {
    const page = await slowPage("Sold out", 500);
    const started = performance.now();
    const { planner } = await run(page, [[order], [waitFor("Thank you")], "done"]);
    expect(planner.requests[2]?.history.at(-1)).toMatchObject({
      kind: "wait",
      outcome: "failed",
      why: expect.stringMatching(/^it did not come within \d s, but the page changed$/),
    });
    expect(planner.requests[2]?.page.text).toContain("Sold out");
    expect(performance.now() - started).toBeLessThan(8_000);
  }, 30_000);

  it("gives up on a page where nothing goes on", async () => {
    const page = await slowPage("never", 600_000);
    const { planner } = await run(page, [[waitFor("Thank you")], "done"]);
    expect(planner.requests[1]?.history).toMatchObject([
      { outcome: "failed", why: "it did not come within 2 s" },
    ]);
  }, 30_000);

  it("is patient when the same wait is planned again", async () => {
    const page = await slowPage("Thank you", 6_000);
    const wait = [waitFor("Thank you")];
    const { result, planner } = await run(page, [[order], wait, wait, "done"]);
    expect(result).toMatchObject({ success: true, steps: 2, llmCalls: 4 });
    expect(planner.requests[3]?.history.slice(1).map((e) => e.outcome)).toEqual([
      "failed",
      "state changed",
    ]);
  }, 30_000);

  it("waits for a quiet page when no text is given", async () => {
    const page = await h.newPage();
    await page.setContent(`<h1>Report</h1><ol></ol><script>let n = 0; const timer = setInterval(() => {
      document.querySelector("ol").insertAdjacentHTML("beforeend", "<li>Row " + n + "</li>");
      if (++n === 6) clearInterval(timer);
    }, 300);</script>`);
    const { planner } = await run(page, [[waitFor()], "done"]);
    expect(planner.requests[1]?.page.text).toContain("Row 5");
  }, 30_000);
});
