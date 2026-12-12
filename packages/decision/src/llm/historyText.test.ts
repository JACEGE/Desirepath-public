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

  it("omits the block when there is no history", () => {
    expect(decideUserText({ goal: "g", candidates: [] })).not.toContain("Steps done");
  });
});
