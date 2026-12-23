import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { SqliteGraphStore } from "@desirepath/memory";
import { type Harness, startHarness } from "./testing/harness.js";
import { runScripted } from "./testing/scriptAnswers.js";
import type { Wanted } from "./testing/scriptedPlan.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

async function open(path = "widgets.html"): Promise<Page> {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/${path}`);
  return page;
}

const done = (page: Page) => page.evaluate("window.__done");
const COUNTRY: Wanted = { kind: "select", target: "Country", text: "Germany" };

describe("a script for a stuck step", () => {
  it("opens a custom dropdown and picks its option, then the planner goes on", async () => {
    const page = await open();
    const { result, planner, prompts, cascadeCalls } = await runScripted({
      page,
      plans: [[COUNTRY], [COUNTRY], "done"],
      answers: [
        `page.getByText("Pick a country").click()\npage.getByText("Germany", { exact: true }).click()`,
      ],
    });
    expect(await done(page)).toEqual(["Germany"]);
    // 2 plans, 1 script, 1 verdict; the cascade is not asked.
    expect(result).toMatchObject({ success: true, steps: 2, llmCalls: 4 });
    expect(planner.requests).toHaveLength(3);
    expect(cascadeCalls()).toBe(0);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('Stuck step: select "Country" with Germany');
  }, 30_000);

  it("works a date picker, looking at it first", async () => {
    const page = await open();
    const date: Wanted = { kind: "fill", target: "Departure date", text: "February 14" };
    const { result, prompts } = await runScripted({
      page,
      plans: [[date], [date], "done"],
      answers: [
        `page.getByLabel("Departure date").click()\npage.getByRole("dialog", { name: "Calendar" }).ariaSnapshot()`,
        `page.getByRole("button", { name: "Next month" }).click()\npage.locator(".day").filter({ hasText: "14" }).click()`,
      ],
    });
    expect(await done(page)).toEqual(["February 14"]);
    expect(result).toMatchObject({ success: true, steps: 3 });
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain('button "Next month"');
    expect(prompts[1]).toContain("line 1 ok: the page changed");
  }, 30_000);

  it("reveals a control that only exists on hover", async () => {
    const page = await open();
    const item: Wanted = { kind: "click", target: "Export list" };
    const { result } = await runScripted({
      page,
      plans: [[item], [item], "done"],
      answers: [
        `page.locator(".tools").hover()\npage.getByRole("button", { name: "Export list" }).click()`,
      ],
    });
    expect(await done(page)).toEqual(["exported"]);
    expect(result).toMatchObject({ success: true, steps: 2 });
  }, 30_000);

  it("types key by key where suggestions need it, and ticks a box only once", async () => {
    const page = await open();
    const city: Wanted = { kind: "click", target: "Berlin suggestion" };
    const { result } = await runScripted({
      page,
      plans: [[city], [city], "done"],
      answers: [
        `page.getByLabel("Accept terms").check()
page.getByLabel("Accept terms").check()
page.getByLabel("City").pressSequentially("Ber")
page.getByRole("button", { name: "Berlin" }).click()`,
      ],
    });
    expect(await done(page)).toEqual(["Berlin"]);
    expect(await page.locator("#terms").isChecked()).toBe(true);
    expect(result).toMatchObject({ success: true, steps: 3 });
  }, 30_000);

  it("works inside an iframe, whose way in the outline names", async () => {
    const page = await open();
    const seat: Wanted = { kind: "select", target: "Seat", text: "Aisle" };
    const frame = `page.frameLocator("iframe[id=\\"seats\\"]")`;
    const { result, prompts } = await runScripted({
      page,
      plans: [[seat], [seat], "done"],
      answers: [`${frame}.getByText("Choose seat").click()\n${frame}.getByText("Aisle").click()`],
    });
    expect(prompts[0]).toContain(`Inside ${frame}`);
    expect(await page.frameLocator("#seats").locator("#seat").innerText()).toBe("Seat: Aisle");
    expect(result).toMatchObject({ success: true, steps: 2 });
  }, 30_000);

  it("corrects a script after its error", async () => {
    const page = await open();
    const { result, prompts } = await runScripted({
      page,
      plans: [[COUNTRY], [COUNTRY], "done"],
      answers: [
        `page.getByText("Pick a country").click()\npage.locator(".list div").click()`,
        `page.getByText("Germany", { exact: true }).click()`,
      ],
    });
    expect(prompts[1]).toContain("line 2 failed: 3 visible elements match");
    expect(prompts[1]).toContain('nth(1) "Germany"');
    expect(await done(page)).toEqual(["Germany"]);
    expect(result.success).toBe(true);
  }, 30_000);

  it("stops after three scripts and leaves the step to the cascade", async () => {
    const page = await open();
    const { result, prompts, cascadeCalls } = await runScripted({
      page,
      plans: [[COUNTRY]],
      answers: [`page.getByRole("combobox", { name: "Nope" }).click()`],
    });
    expect(prompts).toHaveLength(3);
    expect(prompts[2]).toContain("no element matches");
    expect(result.success).toBe(false);
    expect(cascadeCalls()).toBeGreaterThan(0);
  }, 60_000);

  it("replays without a model when every scripted step is one the graph knows", async () => {
    const store = new SqliteGraphStore(":memory:");
    const start: Wanted = { kind: "click", target: "Begin" };
    const args = {
      plans: [[start], [start], "done"] as const,
      answers: [`page.getByRole("tab", { name: "Products" }).click()`],
      deps: { store },
    };
    const first = await runScripted({ ...args, page: await open("spa-tabs.html") });
    expect(first.result).toMatchObject({ success: true, steps: 1 });
    const second = await runScripted({ ...args, page: await open("spa-tabs.html") });
    expect(second.result).toMatchObject({ success: true, steps: 1, llmCalls: 0 });
    store.close();
  }, 30_000);

  it("never claims a replay for a run with a step the graph cannot hold", async () => {
    const store = new SqliteGraphStore(":memory:");
    const fill: Wanted = { kind: "fill", target: "Voucher", text: "none" };
    const args = {
      plans: [[fill, COUNTRY], [COUNTRY], "done"] as const,
      answers: [
        `page.locator("#city").press("ArrowDown")\npage.getByText("Pick a country").click()`,
      ],
      deps: { store },
    };
    const first = await runScripted({ ...args, page: await open() });
    expect(first.result.success).toBe(true);
    const second = await runScripted({ ...args, page: await open() });
    expect(second.result.metrics.replayedSteps).toBe(0);
    store.close();
  }, 30_000);
});

describe("a run that is not stuck", () => {
  it("makes the same model calls with and without a scripter", async () => {
    const plans = [
      [{ kind: "click", target: "Get started" }],
      [{ kind: "click", target: "Products" }],
      "done",
    ] as const;
    const run = async (deps: { scripter?: undefined }) =>
      runScripted({ page: await open("spa-tabs.html"), plans, answers: ["stuck | no"], deps });
    const withIt = await run({});
    const without = await run({ scripter: undefined });
    expect(withIt.prompts).toHaveLength(0);
    expect(withIt.result.llmCalls).toBe(3);
    expect(without.result.llmCalls).toBe(3);
    expect(withIt.planner.requests).toHaveLength(without.planner.requests.length);
  }, 30_000);
});
