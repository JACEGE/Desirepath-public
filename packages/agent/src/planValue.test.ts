import { describe, expect, it } from "vitest";
import type { PlanStep } from "@desirepath/core";
import { plannedValue } from "./planValue.js";

const variables = { password: "hunter2" };
const fill = (extra: Partial<PlanStep>): PlanStep => ({
  candidateId: "c1",
  kind: "fill",
  target: "Field",
  ...extra,
});

describe("plannedValue", () => {
  it("types a variable's value and records its placeholder only", () => {
    expect(plannedValue(fill({ variable: "password" }), variables, "log in")).toEqual({
      value: "hunter2",
      placeholder: "%password%",
    });
  });

  it("records a literal only when it comes from the goal", () => {
    const task = "Search for Ada Lovelace";
    for (const text of ["ada lovelace", "Lovelace, Ada"]) {
      const planned = plannedValue(fill({ text }), variables, task);
      expect(planned).toEqual({ value: text, typed: text, literal: text });
    }
    expect(plannedValue(fill({ text: "Countess" }), variables, task)).toEqual({
      value: "Countess",
      typed: "Countess",
    });
  });

  it("never records or shows a variable's value, even when the goal quotes it", () => {
    for (const text of ["HUNTER2", "pw hunter2"]) {
      expect(plannedValue(fill({ text }), variables, `type ${text}`)).toEqual({ value: text });
    }
  });

  it("has no value for an unknown variable or an empty step", () => {
    expect(plannedValue(fill({ variable: "iban" }), variables, "pay")).toBeNull();
    expect(plannedValue(fill({}), variables, "pay")).toBeNull();
  });
});
