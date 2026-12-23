import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import { type Harness, scriptedDeps, startHarness } from "./testing/harness.js";
import { throwingDeps } from "./testing/throwingDeps.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

async function open(): Promise<Page> {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/sortable.html`);
  return page;
}
const firstName = (page: Page): Promise<string> => page.locator("tbody td").first().innerText();
const sorted = async (page: Page): Promise<boolean> => (await firstName(page)) === "Bach";

describe("sorting a table changes only cells", () => {
  it("replays the sort although the fingerprint stays the same", async () => {
    const store = new SqliteGraphStore(":memory:");
    const page = await open();
    const script = [{ match: /"Last Name"/ }];
    const deps = { ...scriptedDeps(script, "never"), store, isDone: () => sorted(page) };
    const first = await new Agent(page, {}, deps).run("sort by last name");
    expect(first).toMatchObject({ success: true, steps: 1 });
    expect(first.transitions[0]?.sideEffect).toBe(true);

    const again = await open();
    const fake = throwingDeps();
    const second = await new Agent(again, {}, { ...fake, store }).run("sort by last name");
    expect(second).toMatchObject({ success: true, steps: 1, llmCalls: 0 });
    expect(await firstName(again)).toBe("Bach");
    store.close();
  });
});
