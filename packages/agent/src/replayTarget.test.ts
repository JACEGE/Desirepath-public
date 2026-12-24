import { describe, expect, it } from "vitest";
import type { Candidate } from "@desirepath/core";
import { ENTER_FRAME } from "@desirepath/perception";
import { hashRows } from "./knownPlace.js";
import { findCandidate, findKnown } from "./replayTarget.js";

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

describe("findKnown for listed controls", () => {
  const add = (id: string, text?: string, name = "Add"): Candidate => ({
    ...dom,
    id,
    role: "button",
    name,
    locator: `role=button[name="${name}"s] >> nth=${id}`,
    ...(text === undefined ? {} : { row: { text, nth: 0 } }),
  });
  const learnedAmong = (at: number, ...list: Candidate[]) => {
    const { role = "", name = "", locator = "", rowHash } = hashRows(list)[at] ?? {};
    return { role, name, locator, ...(rowHash ? { rowHash } : {}) };
  };
  const found = (target: Parameters<typeof findKnown>[1], ...list: Candidate[]) => {
    const known = findKnown(hashRows(list), target);
    return known && "candidate" in known ? [known.candidate.id, known.sure] : known;
  };
  const doubt = { why: expect.any(String) };
  const [blue, red] = [add("0", "Blue Mug, 12"), add("1", "Red Mug, 12")];

  it("goes by the row, not by the position", () => {
    const target = learnedAmong(1, blue, red);
    expect(found(target, add("0", "Red Mug, 12"), add("1", "Blue Mug, 12"))).toEqual(["0", true]);
    expect(found(target, add("0", "Red Mug, 12"))).toEqual(["0", true]);
    expect(found(target, blue, add("1", "Green Bowl, 12"))).toEqual(doubt);
    expect(found(target, add("0"), add("1"))).toEqual(doubt);
  });

  it("is not sure of a row whose numbers changed, nor of a name whose numbers changed", () => {
    const target = learnedAmong(1, blue, red);
    expect(found(target, blue, add("1", "Red Mug, 9"))).toEqual(["1", false]);
    const pay = learnedAmong(0, add("0", "Water bill", "Pay 84.20"));
    expect(found(pay, add("0", "Water bill", "Pay 412.70"))).toEqual(["0", false]);
  });

  it("does not take a row for known that had a twin when it was learned", () => {
    const target = learnedAmong(0, add("0", "Summer sale"), add("1", "Summer sale"));
    expect(found(target, add("0", "Summer sale"))).toEqual(doubt);
    const big = learnedAmong(0, add("0", "Coffee 500 g"), add("1", "Coffee 250 g"));
    expect(found(big, add("0", "Coffee 250 g"))).toEqual(doubt);
  });

  it("never takes one of several equal controls for one that was learned without a row", () => {
    const old = { role: "button", name: "Add", locator: add("1").locator };
    expect(found(old, add("0"), add("1"))).toEqual(doubt);
    expect(found(old, blue, red)).toEqual(doubt);
    expect(found(old, blue)).toEqual(doubt);
    expect(found(old, add("0"))).toEqual(["0", true]);
    expect(found(old, add("0", undefined, "Save"))).toBeUndefined();
  });

  it("does not count a control of the same name in another frame", () => {
    const framed = { ...add("5"), locator: `iframe${ENTER_FRAME}role=button[name="Add"s]` };
    const { role, name } = framed;
    expect(found({ role, name, locator: framed.locator }, add("0"), framed)).toEqual(["5", true]);
  });

  it("does not take another control for the learned one because it stands at its place", () => {
    const row = { ...dom, role: "generic", name: "Blue Mug", locator: "xpath=/li[1]" };
    const target = { role: "generic", name: "Blue Mug", locator: "xpath=/li[1]" };
    expect(found(target, { ...row, name: "Green Bowl" })).toBeUndefined();
    expect(found(target, { ...row, locator: "xpath=/li[2]" })).toEqual([row.id, true]);
  });

  it("knows a control without a name by its row, else by its place alone", () => {
    const icon = (id: string, text?: string) => ({ ...add(id, text, ""), locator: `xpath=/${id}` });
    const target = learnedAmong(0, icon("0", "Ben"), icon("1", "Carla"));
    expect(found(target, icon("0", "Carla"), icon("1", "Ben"))).toEqual(["1", true]);
    const single = learnedAmong(0, icon("0"));
    expect(found(single, icon("0"))).toEqual(["0", true]);
    expect(found(single, icon("3"))).toBeUndefined();
    expect(found(single, icon("0"), icon("1"))).toEqual(doubt);
  });
});
