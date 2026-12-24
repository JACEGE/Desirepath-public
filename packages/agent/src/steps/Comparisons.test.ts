import type { Candidate } from "@desirepath/core";
import { describe, expect, it } from "vitest";
import type { Observation } from "../StateObserver.js";
import { Comparisons } from "./Comparisons.js";
import { asFound } from "./plannedSteps.js";
import type { Check } from "./stepCheck.js";

const button = (id: string, name: string, context?: string): Candidate => ({
  id,
  role: "button",
  name,
  actions: ["click"],
  source: "dom",
  box: { x: 0, y: 0, w: 1, h: 1 },
  locator: id,
  ...(context === undefined ? {} : { context }),
});
const step = (candidate: Candidate) =>
  asFound({ candidateId: candidate.id, kind: "click", target: candidate.name }, candidate);

const tea = button("c1", "Add", "Tea, 0");
const coffee = button("c2", "Add", "Coffee, 0");
const MENU = "Tea 0 Add, Coffee 0 Add, choose your drinks";

function showing(text: string | undefined, more: Partial<Observation> = {}): Observation {
  const url = "http://x/menu";
  return {
    url,
    state: { version: 2, origin: "http://x", hash: "h" },
    candidates: [tea, coffee],
    ...(text === undefined ? {} : { page: { url, title: "", text, digest: text } }),
    ...more,
  };
}

const CHECK = {} as Check;

function compared(candidate = coffee, on = showing(MENU)) {
  const comparisons = new Comparisons();
  comparisons.note(step(candidate), on, CHECK);
  return comparisons;
}

describe("a comparison of a step with the task", () => {
  const more = button("c3", "Add", "Cake, 0");
  it.each<[string, Observation, boolean]>([
    ["other numbers", showing("Tea 0 Add, Coffee 1 Add, choose your drinks"), true],
    ["more text", showing(`${MENU}. Added!`), true],
    ["another question", showing("Tea 0 Add, Coffee 0 Add, choose your breakfast"), false],
    ["another address", showing(MENU, { url: "http://x/next" }), false],
    ["another list", showing(MENU, { candidates: [tea, coffee, more] }), false],
  ])("holds while the page asks the same: %s", (_what, now, holds) => {
    expect(compared().stillValid(step(coffee), now)).toBe(holds ? CHECK : undefined);
  });

  it("holds for a card whose numbers changed, not for another card or place", () => {
    const comparisons = compared();
    const counted = button("c2", "Add", "Coffee, 1");
    const now = showing(MENU, { candidates: [tea, counted] });
    expect(comparisons.stillValid(step(counted), now)).toBe(CHECK);
    expect(comparisons.stillValid(step(tea), showing(MENU))).toBeUndefined();
    const alike = [button("c1", "Add"), button("c2", "Add")] as const;
    const unnamed = showing(MENU, { candidates: [...alike] });
    const first = compared(alike[0], unnamed);
    expect(first.stillValid(step(alike[0]), unnamed)).toBe(CHECK);
    expect(first.stillValid(step(alike[1]), unnamed)).toBeUndefined();
  });

  it("holds on a page without text while its controls are the same", () => {
    const comparisons = compared(coffee, showing(undefined));
    expect(comparisons.stillValid(step(coffee), showing(undefined))).toBe(CHECK);
    const other = showing(undefined, { state: { version: 2, origin: "http://x", hash: "other" } });
    expect(comparisons.stillValid(step(coffee), other)).toBeUndefined();
  });

  it("holds for the step that led on only while nothing was added", () => {
    const yes = button("c5", "Yes");
    const chat = (text: string) => showing(text, { candidates: [yes] });
    const comparisons = compared(yes, chat("First visit? Yes"));
    comparisons.note(step(coffee), showing(MENU), CHECK);
    comparisons.keepOnly(step(yes), chat("First visit? Yes"));
    expect(comparisons.stillValid(step(coffee), showing(MENU))).toBeUndefined();
    expect(comparisons.stillValid(step(yes), chat("First visit? Yes 2"))).toBe(CHECK);
    expect(comparisons.stillValid(step(yes), chat("First visit? Insurance? Yes"))).toBeUndefined();
  });
});
