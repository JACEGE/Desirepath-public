import { describe, expect, it } from "vitest";
import type { Candidate, HistoryEntry } from "@desirepath/core";
import { historyText, statusLabels } from "./historyText.js";
import { decideUserText, describeCandidate } from "./prompts.js";

const field = (status: Candidate["status"]): Candidate => ({
  id: "c0",
  role: "textbox",
  name: "Password",
  actions: ["fill"],
  box: { x: 0, y: 0, w: 1, h: 1 },
  source: "dom",
  locator: "x",
  status,
});

describe("candidate status in prompts", () => {
  it("labels filled/empty/checked/disabled without any value", () => {
    expect(describeCandidate(field({ filled: true }))).toMatch(/actions: fill \| filled$/);
    expect(describeCandidate(field({ filled: false }))).toMatch(/\| empty$/);
    expect(statusLabels({ checked: true, disabled: true })).toEqual(["checked", "disabled"]);
    expect(describeCandidate(field(undefined))).toMatch(/actions: fill$/);
  });
});

describe("historyText labels", () => {
  it("says which one of several equal controls it was, and why a step failed", () => {
    const more = { kind: "click", role: "button", name: "More", context: "Rent tables" } as const;
    const failed = { ...more, outcome: "failed", why: "is not on the page" } as const;
    expect(historyText([{ ...more, outcome: "state changed" }, failed])).toContain(
      `1. clicked button "More" in "Rent tables" -> state changed
2. clicked button "More" in "Rent tables" -> failed: is not on the page`,
    );
  });

  it("says which state a click left a control in", () => {
    const box = { kind: "click", role: "checkbox", name: "Newsletter" } as const;
    expect(historyText([{ ...box, outcome: "state changed", now: "unchecked" }])).toContain(
      '1. clicked checkbox "Newsletter" -> now unchecked',
    );
  });

  it("shows the model's own description of a vision step next to its position", () => {
    const entry: HistoryEntry = {
      kind: "click",
      role: "unknown",
      name: "",
      at: "x=44,y=44",
      label: "red color swatch",
      outcome: "state changed",
    };
    expect(historyText([entry])).toContain(
      '1. clicked "red color swatch" at x=44,y=44 -> state changed',
    );
  });
});

describe("historyText", () => {
  const entries: HistoryEntry[] = [
    {
      kind: "fill",
      role: "textbox",
      name: "Username",
      placeholder: "%username%",
      outcome: "state changed",
    },
    { kind: "click", role: "button", name: "Login", outcome: "no visible change" },
  ];

  it("is empty without history", () => {
    expect(historyText(undefined)).toBe("");
    expect(historyText([])).toBe("");
  });

  it("lists steps oldest first, placeholders only, before the page", () => {
    const text = decideUserText({
      goal: "g",
      candidates: [field({ filled: true })],
      history: entries,
    });
    expect(text).toContain('1. filled textbox "Username" with %username% -> state changed');
    expect(text).toContain('2. clicked button "Login" -> no visible change');
    expect(text.indexOf("Steps done so far")).toBeLessThan(text.indexOf("<page>"));
  });

  it("tells how a wait ended", () => {
    const wait = { kind: "wait", role: "browser", name: "Data loaded" } as const;
    const text = historyText([
      { ...wait, outcome: "state changed" },
      { ...wait, name: "", outcome: "no visible change" },
      { ...wait, outcome: "failed", why: "it did not come within 8 s" },
    ]);
    expect(text).toContain('1. waited for "Data loaded" -> it came\n');
    expect(text).toContain("2. waited for the page to settle -> it was there\n");
    expect(text).toContain('3. waited for "Data loaded" -> failed: it did not come within 8 s\n');
  });

  it("shows the card text of repeated elements", () => {
    const add = { ...field(undefined), name: "Add to cart", context: "Sauce Labs Backpack $29.99" };
    expect(describeCandidate(add)).toMatch(/ \| in: "Sauce Labs Backpack \$29.99"$/);
  });

  it("omits the block when there is no history", () => {
    expect(decideUserText({ goal: "g", candidates: [] })).not.toContain("Steps done");
  });
});
