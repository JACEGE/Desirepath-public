import { describe, expect, it } from "vitest";
import type { Action, Candidate } from "@desirepath/core";
import { UNLABELED, clickRisk, needsLiveLook, usableLabel } from "./irreversibleGate.js";

const visual: Pick<Candidate, "name" | "source" | "locator"> = {
  name: "region abcdefgh",
  source: "vision",
  locator: "xy=1,2",
};
const dom: Pick<Candidate, "name" | "source" | "locator"> = {
  name: "Sign in",
  source: "dom",
  locator: "l",
};
const click = (name: string, locator: string, label?: string): Action => ({
  kind: "click",
  target: { role: "unknown", name, locator, ...(label ? { label } : {}) },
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

describe("needsLiveLook", () => {
  it("hands off unlabeled visual edges, and moved irreversible ones", () => {
    expect(usableLabel("ok")).toBe(true);
    expect(needsLiveLook(click("r", "xy=1,2"))).toContain("label");
    expect(needsLiveLook(click("r", "xy=1,2", "save icon"))).toBeUndefined();
    expect(needsLiveLook(click("r", "xy=1,2", "Pay now"), true)).toContain("moved");
    expect(needsLiveLook(click("r", "xy=1,2", "save icon"), true)).toBeUndefined();
    expect(needsLiveLook(click("Sign in", "l"))).toBeUndefined();
  });
});
