import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, startHarness } from "./testing/harness.js";
import { runScripted } from "./testing/scriptAnswers.js";
import type { Wanted } from "./testing/scriptedPlan.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const click = (target: string): Wanted => ({ kind: "click", target });
const flip = (flag: string) =>
  `onclick="this.setAttribute('${flag}', this.getAttribute('${flag}') !== 'true')"`;

describe("the state a click leaves a control in", () => {
  it("is part of the history", async () => {
    const page = await h.newPage();
    await page.setContent(`
      <label><input type="checkbox" checked>Newsletter</label>
      <label><input type="radio">Express</label>
      <button role="switch" aria-checked="false" ${flip("aria-checked")}>Alerts</button>
      <button aria-expanded="false" ${flip("aria-expanded")}>Filters</button>
      <button role="tab" aria-selected="false" ${flip("aria-selected")}>Prices</button>
      <button aria-pressed="true" ${flip("aria-pressed")}>Bold</button>
      <details><summary>More</summary>Hidden words</details>
      <button onclick="this.after('Saved')">Save</button>`);
    const { planner } = await runScripted({
      page,
      plans: [
        ["Newsletter", "Express", "Alerts", "Filters", "Prices"].map(click),
        ["Bold", "More", "Save", "Filters"].map(click),
        "done",
      ],
      answers: [],
    });
    const states = planner.requests[2]?.history.map((e) => [e.name, e.now]);
    expect(states).toEqual([
      ["Newsletter", "unchecked"],
      ["Express", "checked"],
      ["Alerts", "checked"],
      ["Filters", "expanded"],
      ["Prices", "selected"],
      ["Bold", "deselected"],
      ["More", "expanded"],
      ["Save", undefined],
      ["Filters", "collapsed"],
    ]);
  }, 30_000);
});
