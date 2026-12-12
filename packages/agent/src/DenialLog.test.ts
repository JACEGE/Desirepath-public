import { describe, expect, it } from "vitest";
import type { Action, Candidate } from "@desirepath/core";
import { DenialLog } from "./DenialLog.js";

const region = (name: string, text?: string): Pick<Candidate, "role" | "name" | "visibleText"> => ({
  role: "unknown",
  name,
  ...(text ? { visibleText: { text, confidence: 0.95 } } : {}),
});
const click = (name: string, label?: string, visibleText?: string): Action => ({
  kind: "click",
  target: {
    role: "unknown",
    name,
    locator: "xy=1,2",
    ...(label ? { label } : {}),
    ...(visibleText ? { visibleText } : {}),
  },
});

describe("DenialLog", () => {
  it("remembers a denied visual control by its text, wherever the box is drawn next", () => {
    const log = new DenialLog();
    log.remember(click("region aaaa", "Continue", "Pay now"), region("region aaaa", "Pay now"));
    expect(log.denied(click("region bbbb"), region("region bbbb", "PAY  now"))).toBe(true);
    expect(log.isDenied(region("region cccc", "Pay now!"))).toBe(true);
    expect(log.isDenied(region("region cccc", "Save draft"))).toBe(false);
    // The model's harmless label of the denied control is not remembered: "Continue" stays clickable.
    expect(log.denied(click("region dddd", "Continue"), region("region dddd"))).toBe(false);
  });

  it("remembers a visual control without OCR by the model's label, a DOM control by role and name", () => {
    const log = new DenialLog();
    log.remember(click("region aaaa", "pay button"), region("region aaaa"));
    expect(log.denied(click("region bbbb", "Pay Button"), region("region bbbb"))).toBe(true);
    const dom = { role: "button", name: "Delete account" };
    log.remember({ kind: "click", target: { ...dom, locator: "l" } }, dom);
    expect(log.isDenied(dom)).toBe(true);
    expect(log.isDenied({ role: "button", name: "Cancel" })).toBe(false);
  });

  it("summarizes what was denied for a failure reason", () => {
    const log = new DenialLog();
    expect(log.summary()).toBeUndefined();
    log.remember(click("region aaaa", undefined, "Jetzt bezahlen"), region("region aaaa"));
    log.remember(click("region bbbb", undefined, "Jetzt bezahlen"), region("region bbbb"));
    expect(log.summary()).toBe('denied irreversible action "Jetzt bezahlen"');
  });
});
