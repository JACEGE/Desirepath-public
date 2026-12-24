import { describe, expect, it } from "vitest";
import { type ClaimCase, click, idle, proofIn, seenIn } from "../testing/claims/claimCase.js";
import { CORRECT_A } from "../testing/claims/correctA.js";
import { CORRECT_B } from "../testing/claims/correctB.js";
import { FALSE_A } from "../testing/claims/falseA.js";
import { FALSE_B } from "../testing/claims/falseB.js";
import { citedSteps, holds } from "./doneSteps.js";
import { lastingEvidence, missedTargets, showsEvidence, weighProof } from "./doneEvidence.js";
import type { Shown } from "./shown.js";

const weigh = (c: ClaimCase, asked = false) =>
  weighProof(c.task, proofIn(c), { ...seenIn(c), asked });
const showing = (text: string): Shown => ({
  page: { url: "http://x/", title: "", text, digest: "d" },
  candidates: [],
});

describe("weighProof", () => {
  it.each([...CORRECT_A, ...CORRECT_B].filter((c) => !c.afterDoubt))("believes: $name", (c) => {
    expect(weigh(c)).toEqual({ missing: [], odd: [] });
  });

  it.each([...FALSE_A, ...FALSE_B])("does not believe: $name", (c) => {
    expect(weigh(c).missing).not.toEqual([]);
    expect(weigh(c, true).missing).not.toEqual([]);
  });

  it("lets words that ask for nothing go only after a doubt, and never without a mark", () => {
    const story = CORRECT_B.filter((c) => c.afterDoubt);
    expect(story).toHaveLength(1);
    for (const c of story) {
      expect(weigh({ ...c, afterDoubt: undefined }).missing).toHaveLength(1);
      expect(weigh(c).missing).not.toEqual([]);
      expect(weigh(c, true)).toMatchObject({ missing: [], odd: [expect.any(String)] });
    }
  });
});

describe("done evidence", () => {
  it("reads step numbers in the ways they are written", () => {
    expect(citedSteps("step 2")).toEqual([2]);
    expect(citedSteps("steps 1, 2 and 4")).toEqual([1, 2, 4]);
    expect(citedSteps("steps 2-4")).toEqual([2, 3, 4]);
    expect(citedSteps("Steps to follow")).toEqual([]);
  });

  it("takes a step quoted with the state it led to, but not with the opposite one", () => {
    const step = { ...click("Newsletter"), now: "unchecked" as const };
    expect(holds(step, 'clicked button "Newsletter" -> now unchecked')).toBe(true);
    expect(holds(step, 'clicked button "Newsletter" -> now checked')).toBe(false);
    expect(holds(step, "now unchecked")).toBe(false);
  });

  it("keeps what the page shows for later runs, where numbers may differ, but not an order", () => {
    const proof = ["2 items", "step 1", "$5, $7, $9"].map((shownBy) => ({ part: "p", shownBy }));
    const kept = lastingEvidence(proof, showing("2 items A $5 B $7 C $9"));
    expect(kept).toEqual(["2 items", "$5, $7, $9"]);
    expect(showsEvidence(showing("11 items A $5 B $7 C $9"), kept)).toBe(true);
    expect(showsEvidence(showing("2 items C $9 B $7 A $5"), kept)).toBe(false);
    expect(showsEvidence(showing("items: 2"), ["2 items"])).toBe(false);
  });

  it("does not keep a message that passes", () => {
    const now = showing("Saved Notes");
    now.page.alerts = "Saved";
    expect(lastingEvidence([{ part: "p", shownBy: "Saved" }], now)).toEqual([]);
  });

  it("reports a named thing that was never found, unless it was found later", () => {
    const missed = { ...idle(click("Reports")), outcome: "failed" as const };
    expect(missedTargets([missed], "open the reports")).toHaveLength(1);
    expect(missedTargets([missed], "log in")).toEqual([]);
    expect(missedTargets([missed, click("Reports, 2 new")], "open the reports")).toEqual([]);
  });
});
