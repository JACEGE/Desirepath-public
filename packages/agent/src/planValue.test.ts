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
    expect(plannedValue(fill({ variable: "password" }), variables, { task: "log in" })).toEqual({
      value: "hunter2",
      placeholder: "%password%",
    });
  });

  it("records what a repeat may type again, but no number the task does not give", () => {
    const task = "Search for Ada Lovelace";
    for (const text of ["ada lovelace", "Countess"]) {
      const planned = plannedValue(fill({ text }), variables, { task });
      expect(planned).toEqual({ value: text, typed: text, literal: text });
    }
    expect(plannedValue(fill({ text: "1815" }), variables, { task })).toEqual({
      value: "1815",
      typed: "1815",
    });
    expect(plannedValue(fill({ text: "" }), variables, { task })).toEqual({
      value: "",
      literal: "",
    });
  });

  it("records every option: it is on the page again or the step fails", () => {
    const option = fill({ kind: "select", text: "Standard (4.99)" });
    expect(plannedValue(option, variables, { task: "Choose the cheapest delivery" })?.literal).toBe(
      "Standard (4.99)",
    );
  });

  it("records only what the task gives in a password field", () => {
    const on = { task: "Sign up as Ada with open sesame", secret: true } as const;
    expect(plannedValue(fill({ text: "open sesame" }), variables, on)?.literal).toBe("open sesame");
    expect(plannedValue(fill({ text: "correct horse" }), variables, on)).toEqual({
      value: "correct horse",
      typed: "correct horse",
    });
  });

  it("never records or shows a variable's value, even when the goal quotes it", () => {
    for (const text of ["HUNTER2", "pw hunter2"]) {
      expect(plannedValue(fill({ text }), variables, { task: `type ${text}` })).toEqual({
        value: text,
      });
    }
  });

  it("has no value for an unknown variable or an empty step", () => {
    expect(plannedValue(fill({ variable: "iban" }), variables, { task: "pay" })).toBeNull();
    expect(plannedValue(fill({}), variables, { task: "pay" })).toBeNull();
  });
});
