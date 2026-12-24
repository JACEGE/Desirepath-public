import { describe, expect, it } from "vitest";
import type { Action, Candidate } from "@desirepath/core";
import { UNLABELED, clickRisk, isFinal, needsLiveLook, usableLabel } from "./irreversibleGate.js";

type Clicked = Pick<Candidate, "name" | "source" | "locator" | "visibleText">;
const visual: Clicked = {
  name: "region abcdefgh",
  source: "vision",
  locator: "xy=1,2",
};
const dom: Clicked = {
  name: "Sign in",
  source: "dom",
  locator: "l",
};
const click = (name: string, locator: string, label?: string, visibleText?: string): Action => ({
  kind: "click",
  target: {
    role: "unknown",
    name,
    locator,
    ...(label ? { label } : {}),
    ...(visibleText ? { visibleText } : {}),
  },
});
const read = (text: string, confidence = 0.95): Clicked => ({
  ...visual,
  visibleText: { text, confidence },
});

describe("clickRisk", () => {
  it("lets labeled harmless visual clicks and DOM clicks run", () => {
    expect(clickRisk(click(visual.name, "xy=1,2", "save icon"), visual)).toBeUndefined();
    expect(clickRisk(click("Sign in", "l"), dom)).toBeUndefined();
  });

  it("flags an irreversible label on a visual control", () => {
    expect(clickRisk(click(visual.name, "xy=1,2", "Pay now"), visual)).toMatch(/pay/i);
    expect(clickRisk(click(visual.name, "xy=1,2", "Jetzt kaufen"), visual)).toMatch(/kaufen/i);
  });

  it("fails closed on unlabeled visual clicks, but not on fills", () => {
    expect(clickRisk(click(visual.name, "xy=1,2"), visual)).toBe(UNLABELED);
    expect(clickRisk(click(visual.name, "xy=1,2", "?"), visual)).toBe(UNLABELED);
    const fill: Action = {
      kind: "fill",
      target: { role: "unknown", name: "x", locator: "xy=1,2" },
    };
    expect(clickRisk(fill, visual)).toBeUndefined();
  });
});

describe("clickRisk with OCR text", () => {
  it("flags irreversible OCR text although the model's label is harmless", () => {
    expect(clickRisk(click(visual.name, "xy=1,2", "Continue"), read("Pay now"))).toMatch(/pay/i);
    expect(clickRisk(click(visual.name, "xy=1,2", "Weiter"), read("Löschen"))).toMatch(/löschen/i);
    expect(clickRisk(click(visual.name, "xy=1,2", "Weiter", "Jetzt bezahlen"), visual)).toMatch(
      /bezahlen/i,
    );
  });

  it("accepts readable OCR text as a substitute for the label, still failing closed without both", () => {
    expect(clickRisk(click(visual.name, "xy=1,2"), read("Save draft"))).toBeUndefined();
    expect(clickRisk(click(visual.name, "xy=1,2"), read("Save draft", 0.4))).toBe(UNLABELED);
    expect(clickRisk(click(visual.name, "xy=1,2"), read("?"))).toBe(UNLABELED);
  });

  it("flags low-confidence OCR text that reads irreversible (fail closed)", () => {
    expect(clickRisk(click(visual.name, "xy=1,2", "Next"), read("Pay now", 0.35))).toMatch(/pay/i);
  });
});

describe("needsLiveLook", () => {
  it("hands off visual edges with neither label nor stored text", () => {
    expect(usableLabel("ok")).toBe(true);
    expect(needsLiveLook(click("r", "xy=1,2"))).toContain("label");
    expect(needsLiveLook(click("r", "xy=1,2", "save icon"))).toBeUndefined();
    expect(needsLiveLook(click("r", "xy=1,2", undefined, "Save draft"))).toBeUndefined();
    expect(needsLiveLook(click("Sign in", "l"))).toBeUndefined();
  });
});

describe("a final step", () => {
  const button = (name: string) => ({ name, source: "dom" as const, locator: "l" });
  it.each(["Reserve now", "Jetzt buchen", "Pay now"])("is one named %s", (name) => {
    expect(isFinal(click(name, "l"), button(name))).toBe(true);
  });
  it.each(["Continue", "Back", "Bookmarks", "Zurück"])("is not one named %s", (name) => {
    expect(isFinal(click(name, "l"), button(name))).toBe(false);
  });
  it("needs no confirmation when it only commits to a choice", () => {
    expect(clickRisk(click("Reserve now", "l"), button("Reserve now"))).toBeUndefined();
  });
  it("is Enter in a form that ends in one", () => {
    const press: Action = {
      kind: "press",
      target: { role: "textbox", name: "Name", locator: "l" },
    };
    expect(isFinal(press, { ...button("Name"), form: { submits: ["Book"] } })).toBe(true);
  });
});
