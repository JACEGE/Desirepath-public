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
