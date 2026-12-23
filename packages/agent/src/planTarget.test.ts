import { describe, expect, it } from "vitest";
import type { Candidate, PlanStep } from "@desirepath/core";
import { relocate } from "./planTarget.js";
import type { Observation } from "./StateObserver.js";

function button(id: string, name: string, nth?: number, context?: string): Candidate {
  const locator = `role=button[name="${name}"s]${nth === undefined ? "" : ` >> nth=${nth}`}`;
  const box = { x: 0, y: 0, w: 9, h: 9 };
  return { id, role: "button", name, actions: ["click"], box, source: "dom", locator, context };
}
const page = (...candidates: Candidate[]): Observation => ({
  candidates,
  state: { version: 1, origin: "http://x", hash: "h" },
  url: "http://x/",
});
const step = (candidateId: string): PlanStep => ({ candidateId, kind: "click", target: "any" });

describe("relocate", () => {
  it("follows an element whose label an earlier step changed", () => {
    const planned = page(button("a", "Cart, empty"), button("b", "Add"));
    const now = page(button("c", "Cart, 1 item"), button("d", "Remove"));
    expect(relocate(step("a"), planned, now)?.id).toBe("c");
    expect(relocate(step("b"), planned, now)).toBeUndefined();
  });

  it("follows one of several equal elements when the one before it is gone", () => {
    const planned = page(button("a", "Add", 0, "Mug"), button("b", "Add", 1, "Bowl"));
    const now = page(button("c", "Remove"), button("d", "Add", undefined, "Bowl"));
    expect(relocate(step("b"), planned, now)?.id).toBe("d");
  });
});
