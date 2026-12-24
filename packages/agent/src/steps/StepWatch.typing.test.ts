import type { Candidate, PlanStep } from "@desirepath/core";
import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import type { Observation } from "../StateObserver.js";
import { element, link, on, seenOn, stepOn, watching } from "../testing/watchedSteps.js";

const URL = "http://x/list";
const field: Candidate = { ...element("c5", "textbox", "New entry"), actions: ["fill"] };
const enterIn: Candidate = { ...field, id: `${field.id}:enter` };
const tick = (name: string) => element(name, "checkbox", `Tick ${name}`);

/** The list with so many entries; its hash tells its controls apart, as the real one does. */
function list(...entries: string[]): Observation {
  const candidates = [field, ...entries.map(tick)];
  const text = `My list: ${entries.join(" ")}`;
  return {
    url: URL,
    state: { version: 2, origin: "http://x", hash: candidates.map((c) => c.name).join() },
    candidates,
    page: { url: URL, title: "", text, digest: text },
  };
}

const type = (text: string): PlanStep => ({
  candidateId: null,
  kind: "fill",
  target: field.name,
  text,
});
const ENTER: PlanStep = { candidateId: null, kind: "press", target: field.name };
const TICK_RYE: PlanStep = { candidateId: null, kind: "click", target: "Tick Rye" };
const [MILK, RYE, TEA] = [type("Milk"), type("Rye"), type("Tea")];
const PLAN = [stepOn(link), MILK, ENTER, RYE, ENTER, TEA, ENTER, TICK_RYE];

function arrivingAt(page: Observation, step: PlanStep) {
  const watched = watching();
  watched.watch.begin(PLAN, on, []);
  watched.asked.length = 0;
  watched.watch.arrive(step, page, []);
  return watched;
}

describe("typing on a page the planner had not seen", () => {
  it("waits for the answer about itself: a field may save what is typed at once", async () => {
    const { watch, open, asked } = arrivingAt(list(), MILK);
    expect(asked).toEqual([["New entry"], ["New entry"]]);
    const typed = watch.allows(MILK, seenOn(field, list()), []);
    await expect(Promise.race([typed, sleep(50, "waits")])).resolves.toBe("waits");
    open[1]?.([{ step: MILK, concern: "differs" }]);
    await expect(typed).resolves.toBe(false);
  });

  it("is asked about once for a list that only grows by what is typed, and so is Enter", async () => {
    const { watch, asked, answer } = arrivingAt(list("Milk"), RYE);
    answer([]);
    const pages = [list("Milk"), list("Milk", "Rye"), list("Milk", "Rye", "Tea")];
    for (const [i, typing] of [RYE, TEA].entries()) {
      const [before = on, after = on] = pages.slice(i);
      for (const [step, candidate, to] of [
        [typing, field, before],
        [ENTER, enterIn, after],
      ] as const) {
        watch.arrive(step, before, []);
        await expect(watch.allows(step, seenOn(candidate, before), [])).resolves.toBe(true);
        watch.acted(step, to, { candidate, from: before });
      }
    }
    expect(asked).toEqual([["New entry"], ["New entry"]]);
    // What came with an entry is new, and may be the wrong one.
    watch.arrive(TICK_RYE, pages[2] ?? on, []);
    expect(asked.slice(2)).toEqual([["Tick Rye"]]);
  });
});
