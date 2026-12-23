import { describe, expect, it } from "vitest";
import { pickOption } from "./pickOption.js";

const pick = (texts: readonly string[], wanted: string) => {
  const options = texts.map((text, i) => ({ text, value: `v${i}`, disabled: text.endsWith("!") }));
  const found = pickOption(options, wanted);
  return typeof found === "string" ? found : texts[found.index];
};

describe("pickOption", () => {
  for (const [texts, wanted, expected] of [
    [["Small", "Extra Small"], "Small", "Small"],
    [["Small", "Large"], "large", "Large"],
    [["Small", "Large"], "v1", "Large"],
    [["1 adult", "2 adults", "12 adults"], "2", "2 adults"],
    [
      ["Name", "Price: low to high", "Price: high to low"],
      "price low to high",
      "Price: low to high",
    ],
    [["Name", "Price: high to low"], "price low to high", "none"],
    [["Standard (3-5 days)", "Express (1 day)"], "Express", "Express (1 day)"],
    [["Small (S)", "Extra Small (XS)"], "small", "several"],
    [["No insurance", "Full cover"], "insurance", "none"],
    [["No insurance", "Full cover"], "no insurance", "No insurance"],
    [["Red", "Blue"], "Green", "none"],
    [["Redwood", "Blue"], "Red", "none"],
    [["Red!", "Blue"], "Red", "none"],
    [["Pick one", "Blue"], "", "none"],
  ] as const) {
    it(`${wanted || "nothing"} of ${texts.join(", ")}`, () => {
      expect(pick(texts, wanted)).toBe(expected);
    });
  }
});
