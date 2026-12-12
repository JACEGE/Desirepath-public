import { describe, expect, it } from "vitest";
import type { Candidate } from "@desirepath/core";
import { findCandidate } from "./replayTarget.js";

const visual = (name: string, xy: string): Candidate => ({
  id: name,
  role: "unknown",
  name,
  actions: ["click"],
  box: { x: 0, y: 0, w: 90, h: 30 },
  source: "vision",
  locator: `xy=${xy}`,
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

  it("falls back to the only visual candidate when xy and signature moved with the layout", () => {
    expect(findCandidate([dom, visual("region bbbb", "187,307")], stored)?.locator).toBe(
      "xy=187,307",
    );
  });

  it("never uses the fallback or a looser match for a visual edge labeled irreversible", () => {
    const live = [visual("region bbbb", "187,307")];
    expect(findCandidate(live, { ...stored, label: "Pay now" })).toBeUndefined();
    expect(findCandidate(live, { ...stored, label: "save icon" })?.locator).toBe("xy=187,307");
    const exact = [visual("region aaaa", "50,50")];
    expect(findCandidate(exact, { ...stored, label: "Pay now" })?.name).toBe("region aaaa");
  });

  it("does not guess among several visual candidates, nor for DOM targets", () => {
    const two = [visual("region bbbb", "1,1"), visual("region cccc", "2,2")];
    expect(findCandidate(two, stored)).toBeUndefined();
    expect(
      findCandidate([visual("region bbbb", "1,1")], { ...stored, locator: "l" }),
    ).toBeUndefined();
  });
});
