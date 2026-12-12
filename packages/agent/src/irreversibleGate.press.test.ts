import { describe, expect, it } from "vitest";
import type { Action, Candidate } from "@desirepath/core";
import { DenialLog } from "./DenialLog.js";
import { UNNAMED_SUBMIT, clickRisk } from "./irreversibleGate.js";

type Field = Pick<Candidate, "name" | "source" | "locator" | "form" | "role" | "actions">;
const press: Action = { kind: "press", target: { role: "textbox", name: "x", locator: "l" } };
const field = (name: string, submits?: string[]): Field => ({
  name,
  role: "textbox",
  actions: ["press"],
  source: "dom",
  locator: "l",
  ...(submits ? { form: { submits } } : {}),
});

describe("clickRisk for Enter in a text field", () => {
  it("is judged by the names of the form's submit controls", () => {
    expect(clickRisk(press, field("Card holder", ["Pay now"]))).toMatch(/pay/i);
    expect(clickRisk(press, field("Name", ["Save", "Jetzt kaufen"]))).toMatch(/kaufen/i);
    expect(clickRisk(press, field("Address", ["Delete account"]))).toMatch(/delete/i);
  });

  it("is judged by the field's own name", () => {
    expect(clickRisk(press, field("Send message", []))).toMatch(/send/i);
    expect(clickRisk(press, field("Send message"))).toMatch(/send/i);
  });

  it("fails closed when a submit control has no readable name", () => {
    expect(clickRisk(press, field("Coupon", [""]))).toBe(UNNAMED_SUBMIT);
    expect(clickRisk(press, field("Coupon", ["Apply", "?"]))).toBe(UNNAMED_SUBMIT);
  });

  it("lets Enter run for harmless submit buttons, no submit control, or no form", () => {
    expect(clickRisk(press, field("Search", ["Search"]))).toBeUndefined();
    expect(clickRisk(press, field("Email", []))).toBeUndefined();
    expect(clickRisk(press, field("Todo"))).toBeUndefined();
  });
});

describe("DenialLog keeps Enter and the field apart", () => {
  it("a denied Enter does not hide the field itself", () => {
    const log = new DenialLog();
    const enter = field("Card holder", ["Pay now"]);
    log.remember(press, enter);
    expect(log.isDenied(enter)).toBe(true);
    expect(log.isDenied({ ...enter, actions: ["fill"] })).toBe(false);
    expect(
      log.denied(
        { kind: "fill", target: { role: "textbox", name: "Card holder", locator: "l" } },
        enter,
      ),
    ).toBe(false);
  });
});
