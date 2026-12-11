import { describe, expect, it } from "vitest";
import { locatorFor } from "./locatorFor.js";

const base = { role: "button", name: "Sign in", nth: 0, count: 1, xpath: "/html[1]/body[1]" };

describe("locatorFor", () => {
  it("prefers exact role+name", () => {
    expect(locatorFor(base)).toBe('role=button[name="Sign in"s]');
  });
  it("adds nth for duplicates", () => {
    expect(locatorFor({ ...base, nth: 3, count: 8 })).toBe('role=button[name="Sign in"s] >> nth=3');
  });
  it("quotes names safely", () => {
    expect(locatorFor({ ...base, name: 'Say "hi"' })).toBe('role=button[name="Say \\"hi\\""s]');
  });
  it("falls back to xpath without a name or for generic roles", () => {
    expect(locatorFor({ ...base, name: "" })).toBe("xpath=/html[1]/body[1]");
    expect(locatorFor({ ...base, role: "generic" })).toBe("xpath=/html[1]/body[1]");
  });
});
