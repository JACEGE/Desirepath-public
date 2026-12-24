import { describe, expect, it } from "vitest";
import type { Candidate } from "@desirepath/core";
import { findCandidate } from "./replayTarget.js";

const visual = (name: string, xy: string, text?: string): Candidate => ({
  id: name,
  role: "unknown",
  name,
  actions: ["click"],
  box: { x: 0, y: 0, w: 90, h: 30 },
  source: "vision",
  locator: `xy=${xy}`,
  ...(text ? { visibleText: { text, confidence: 0.95 } } : {}),
});
const dom: Candidate = { ...visual("Continue", "0,0"), role: "link", source: "dom", locator: "l" };
const stored = { role: "unknown", name: "region aaaa", locator: "xy=182,340" };

describe("findCandidate for stored detector boxes", () => {
  it("matches by locator or region signature first", () => {
    const list = [visual("region zzzz", "10,10"), visual("region aaaa", "50,50")];
    expect(findCandidate(list, stored)?.name).toBe("region aaaa");
    expect(findCandidate(list, { ...stored, name: "x", locator: "xy=10,10" })?.name).toBe(
      "region zzzz",
    );
  });

  it("never takes a lone visual box for the stored control without matching text", () => {
    const live = [dom, visual("region bbbb", "187,307")];
    expect(findCandidate(live, stored)).toBeUndefined();
    expect(findCandidate(live, { ...stored, visibleText: "Save draft" })).toBeUndefined();
    expect(findCandidate(live, { ...stored, label: "save icon" })).toBeUndefined();
  });

  it("finds a moved control by its OCR text (normalized), and only when unique", () => {
    const stored2 = { ...stored, visibleText: "Save draft" };
    const moved = [
      visual("region bbbb", "187,307", "SAVE  draft!"),
      visual("region cccc", "9,9", "Cancel"),
    ];
    expect(findCandidate(moved, stored2)?.name).toBe("region bbbb");
    expect(findCandidate([visual("region bbbb", "1,1", "Archive")], stored2)).toBeUndefined();
    const twice = [
      visual("region bbbb", "1,1", "Save draft"),
      visual("region cccc", "2,2", "Save draft"),
    ];
    expect(findCandidate(twice, stored2)).toBeUndefined();
  });

  it("accepts a moved irreversible control only when its text is exactly the same", () => {
    const pay = { ...stored, label: "pay button", visibleText: "Pay now" };
    expect(findCandidate([visual("region bbbb", "1,1", "Pay now")], pay)?.name).toBe("region bbbb");
    expect(findCandidate([visual("region bbbb", "1,1", "PAY NOW")], pay)).toBeUndefined();
    expect(findCandidate([visual("region bbbb", "1,1", "Pay now!")], pay)).toBeUndefined();
  });

  it("rejects the same box when it now reads differently", () => {
    const same = [visual("region aaaa", "50,50", "Archive")];
    expect(findCandidate(same, { ...stored, visibleText: "Save draft" })).toBeUndefined();
    expect(findCandidate(same, stored)?.name).toBe("region aaaa");
  });

  it("does not guess for DOM targets", () => {
    expect(
      findCandidate([visual("region bbbb", "1,1")], { ...stored, locator: "l" }),
    ).toBeUndefined();
  });
});

describe("findCandidate for fields with a derived name", () => {
  const field: Candidate = { ...dom, role: "combobox", name: "Name", locator: "xpath=/a" };
  const target = { role: "combobox", name: "Name", locator: "xpath=/b" };

  it("trusts their place only, not the name", () => {
    const derived: Candidate = { ...field, nameFrom: "text" };
    expect(findCandidate([derived], target)).toBeUndefined();
    expect(findCandidate([derived], { ...target, locator: "xpath=/a" })).toBe(derived);
    expect(findCandidate([field], target)).toBe(field);
  });
});
