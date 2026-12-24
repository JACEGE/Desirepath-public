import type { Candidate, PlanStep } from "@desirepath/core";
import { describe, expect, it } from "vitest";
import type { Observation } from "../StateObserver.js";
import { settles } from "./settled.js";

const element = (role: string, name: string, more: Partial<Candidate> = {}): Candidate => ({
  id: name,
  role,
  name,
  actions: ["click"],
  box: { x: 0, y: 0, w: 1, h: 1 },
  source: "dom",
  locator: name,
  ...more,
});
const page = (...candidates: Candidate[]): Observation => ({
  url: "http://x/",
  state: { version: 2, origin: "http://x", hash: "h" },
  candidates,
});
const step = (target: string, more: Partial<PlanStep> = {}): PlanStep => ({
  kind: "click",
  target,
  candidateId: null,
  ...more,
});
const by = (done: PlanStep, candidate: Candidate, from: Observation, to = from) => ({
  step: done,
  candidate,
  from,
  to,
});
const EMPTY = page();

describe("an objection to a step that was done", () => {
  it("is settled by another value for the same field only", () => {
    const wrong = step("Size", { kind: "select", text: "M" });
    const objection = { step: wrong, concern: "differs" } as const;
    const size = element("combobox", "Size");
    const other = step("Size", { kind: "select", text: "L" });
    expect(settles(objection, true, by(other, size, page(size)))).toBe(true);
    const colour = step("Colour", { kind: "select", text: "L" });
    expect(settles(objection, true, by(colour, size, page(size)))).toBe(false);
  });

  it("is settled once the choice is off", () => {
    const objection = { step: step("Red"), concern: "differs" } as const;
    const box = (checked: boolean) => page(element("checkbox", "Red", { status: { checked } }));
    const gift = element("checkbox", "Gift");
    expect(settles(objection, true, by(step("Gift"), gift, box(true)))).toBe(false);
    expect(settles(objection, true, by(step("Red"), gift, box(true), box(false)))).toBe(true);
  });

  it("is settled by another one of several equal controls, not by any other button", () => {
    const [a, b] = [
      element("button", "Choose A", { context: "A" }),
      element("button", "Choose B", { context: "B" }),
    ];
    const next = element("button", "Next");
    const on = page(a, b, next);
    const objection = { step: step("Choose A"), concern: "differs" } as const;
    expect(settles(objection, true, by(step("Next"), next, on, EMPTY))).toBe(false);
    expect(settles(objection, true, by(step("Choose B"), b, on, EMPTY))).toBe(true);
  });
});

describe("an objection to a step that was not done", () => {
  it("is settled by doing something else, unless a choice is still to be made", () => {
    const objection = { step: step("Account A"), concern: "differs" } as const;
    const menu = element("link", "Menu");
    expect(settles(objection, false, by(step("Menu"), menu, page(menu)))).toBe(true);
    expect(settles(objection, true, by(step("Menu"), menu, page(menu)))).toBe(false);
    const early = { ...objection, concern: "first" } as const;
    expect(settles(early, true, by(step("Menu"), menu, page(menu)))).toBe(true);
  });
});
