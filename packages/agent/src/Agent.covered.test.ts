import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { selectCandidates } from "@desirepath/decision";
import { DomPerceiver } from "@desirepath/perception";
import { Executor } from "./Executor.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { runScripted } from "./testing/scriptAnswers.js";
import type { Wanted } from "./testing/scriptedPlan.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

async function open(query: string): Promise<Page> {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/covered.html?${query}`);
  return page;
}
const click = (target: string): Wanted => ({ kind: "click", target });
const variables = { mail: "me@example.com" };
const steps = (page: Page) => page.evaluate("window.__steps");
const signal = new AbortController().signal;

describe("a control under something else", () => {
  for (const [query, cover] of [
    ["", 'dialog "Newsletter for %mail%"'],
    ["plain", 'layer "Stay in touch, %mail%"'],
  ] as const) {
    it(`names the ${cover} that came up after the plan, and lists its controls`, async () => {
      const page = await open(query);
      const { result, planner } = await runScripted({
        page,
        plans: [
          [click("Show details"), click("Add to basket")],
          [click("No thanks"), click("Add to basket")],
          "done",
        ],
        answers: [],
        config: { variables },
      });
      expect(result).toMatchObject({ success: true, steps: 3 });
      expect(await steps(page)).toEqual(["details", "ordered"]);
      const next = planner.requests[1];
      expect(next?.history.at(-1)).toMatchObject({
        name: "Add to basket",
        outcome: "failed",
        why: `is covered by <page>${cover}</page>`,
      });
      expect(next?.candidates.map((c) => c.name)).toEqual(["No thanks"]);
    }, 30_000);
  }

  it("says why a click did not go through, and can do the step once the way is free", async () => {
    const page = await open("bar");
    const { result, planner } = await runScripted({
      page,
      plans: [[click("Order sample")], [click("Only necessary"), click("Order sample")], "done"],
      answers: [],
    });
    expect(result).toMatchObject({ success: true, steps: 2 });
    expect(await steps(page)).toEqual(["sample"]);
    expect(planner.requests[1]?.history).toMatchObject([
      {
        name: "Order sample",
        outcome: "failed",
        why: 'is covered by <page>layer "We use cookies"</page>',
      },
    ]);
  }, 30_000);

  it("tells it for a stuck step and for a script line, too", async () => {
    const page = await open("bar");
    const { prompts } = await runScripted({
      page,
      plans: [[click("Order sample")], [click("Order sample")], "done"],
      answers: [
        `page.getByRole("button", { name: "Order sample" }).click()`,
        `page.getByRole("button", { name: "Only necessary" }).click()`,
      ],
    });
    const cover = 'is covered by <page>layer "We use cookies"</page>';
    expect(prompts[0]).toContain(`Stuck step: click "Order sample": "Order sample" ${cover}`);
    expect(prompts[1]).toContain('it is covered by layer "We use cookies"');
  }, 60_000);

  it("sees what the page puts over an iframe", async () => {
    const page = await h.newPage();
    await page.setContent(`<iframe style="width:400px;height:300px" srcdoc="<button>Inside</button>"></iframe>
      <div role="alertdialog" aria-label="Wait" style="position:fixed;inset:0;background:#fff">x</div>`);
    const locator = "iframe >> internal:control=enter-frame >> button";
    const step = { kind: "click", locator } as const;
    expect(await new Executor(page).execute(step, { signal, timeoutMs: 1500 })).toMatchObject({
      ok: false,
      why: 'is covered by <page>alertdialog "Wait"</page>',
    });
  }, 30_000);

  it("keeps the controls of the layer in the list of a page with too many controls", async () => {
    const page = await open("bar&links=300");
    const candidates = await new DomPerceiver().perceive(page, signal);
    const { shown } = selectCandidates({ goal: "order basket article 7", candidates, limit: 100 });
    expect(candidates.length).toBeGreaterThan(100);
    expect(shown.map((c) => c.name)).toContain("Only necessary");
  }, 30_000);
});
