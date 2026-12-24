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

  const FLOATING = "position:absolute;left:0;top:0;width:100%;height:100%";
  const shadow = (html: string) =>
    `<x-search></x-search><script>document.querySelector("x-search")
      .attachShadow({ mode: "open" }).innerHTML = ${JSON.stringify(html)};</script>`;
  for (const [what, html] of [
    ["in a component", shadow(`<input aria-label="Filter">`)],
    [
      "under its own hint",
      `<div style="position:relative;width:200px"><input aria-label="Filter" style="width:200px">
       <span style="${FLOATING}">Type here</span></div>`,
    ],
    [
      "under a bar that stays while the page scrolls",
      `<header style="position:fixed;top:0;left:0;right:0;height:120px;background:#fff">Shop</header>
       <div style="height:900px"></div><input aria-label="Filter"><div style="height:2000px"></div>
       <script>scrollTo(0, 880)</script>`,
    ],
  ] as const) {
    it(`types into a field ${what}`, async () => {
      const page = await h.newPage();
      await page.setContent(html);
      const step = { kind: "fill", locator: `role=textbox[name="Filter"]`, value: "ab" } as const;
      const done = await new Executor(page).execute(step, { signal, timeoutMs: 1500 });
      expect(done).toMatchObject({ ok: true });
      expect(await page.getByRole("textbox").inputValue()).toBe("ab");
    }, 30_000);
  }

  it("clicks a button in a component without waiting for it to be uncovered", async () => {
    const page = await h.newPage();
    await page.setContent(shadow(`<button onclick="this.textContent = 'Found'">Find</button>`));
    const step = { kind: "click", locator: "role=button" } as const;
    const done = await new Executor(page).execute(step, { signal, timeoutMs: 5000 });
    expect(done).toMatchObject({ ok: true });
    expect(await page.getByRole("button").innerText()).toBe("Found");
  }, 30_000);

  for (const [what, cover] of [
    [
      "a layer as large as the form",
      `<div style="position:absolute;inset:-20px;background:#fff">Sending</div>`,
    ],
    ["another control", `<button style="${FLOATING}">Chat</button>`],
  ] as const) {
    it(`does not type into a field under ${what}`, async () => {
      const page = await h.newPage();
      await page.setContent(`<div style="position:relative;margin:50px;width:200px">
        <input aria-label="Filter" style="width:200px">${cover}</div>`);
      const step = { kind: "fill", locator: "input", value: "ab" } as const;
      const done = await new Executor(page).execute(step, { signal, timeoutMs: 1500 });
      expect(done).toMatchObject({
        ok: false,
        why: expect.stringMatching(/^is covered by <page>/),
      });
    }, 30_000);
  }

  it("lists a field that its own hint covers all over", async () => {
    const page = await h.newPage();
    await page.setContent(`<div style="position:relative;width:200px">
      <input aria-label="Filter" style="width:200px"><span style="${FLOATING}">Type here</span></div>`);
    const candidates = await new DomPerceiver().perceive(page, signal);
    expect(candidates.map((c) => c.name)).toEqual(["Filter"]);
  }, 30_000);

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
