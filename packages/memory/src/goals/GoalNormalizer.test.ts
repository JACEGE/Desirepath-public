import { describe, expect, it } from "vitest";
import { RuleBasedGoalNormalizer } from "./GoalNormalizer.js";

describe("RuleBasedGoalNormalizer", () => {
  const n = new RuleBasedGoalNormalizer();
  it.each([
    ["Log in", "login"],
    ["Please sign in to my account!", "login account"],
    ["login", "login"],
    ["  Sign-in  ", "login"],
    ["Log out", "logout"],
    ["Check out the cart", "checkout cart"],
  ])("%s -> %s", (input, expected) => {
    expect(n.normalizeSync(input)).toBe(expected);
  });

  it.each([
    ["Find C++ jobs", "Find C# jobs"],
    ["Set the offset to -5", "Set the offset to 5"],
    ["Show flats under < 500", "Show flats under > 500"],
    ["Send $50 to Ada", "Send €50 to Ada"],
    ["Book a table for 5/12/2026", "Book a table for 5.12.2026"],
    ["Transfer 1.250", "Transfer 1,250"],
    ["Take 5% off", "Take 5 off"],
  ])("keeps apart what only a sign tells apart: %s, %s", (one, other) => {
    expect(n.normalizeSync(one)).not.toBe(n.normalizeSync(other));
  });

  it.each([
    ["Buy the mug (blue), then check out.", "buy the mug: blue; check out"],
    ['Search for "Thor Hammer"!', "search for Thor Hammer"],
    ["Book room 5.", "Book room 5"],
    ["¿Dónde está la caja?", "dónde está la caja"],
    ["搜索「雷神之锤」。", "搜索 雷神之锤"],
  ])("takes no notice of what only divides words: %s", (one, other) => {
    expect(n.normalizeSync(one)).toBe(n.normalizeSync(other));
  });

  it("maps synonyms to the same goal", async () => {
    expect(await n.normalize("Sign in")).toBe(await n.normalize("log in."));
  });
  it("falls back to the plain text when only stopwords remain", () => {
    expect(n.normalizeSync("To the")).toBe("to the");
  });
  it("accepts custom synonyms", () => {
    expect(new RuleBasedGoalNormalizer([["buy", "checkout"]]).normalizeSync("buy it")).toBe(
      "checkout it",
    );
  });
});
