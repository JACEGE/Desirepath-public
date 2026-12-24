import type { PartCheckRequest } from "@desirepath/core";
import { describe, expect, it } from "vitest";
import { PartsAhead } from "./PartsAhead.js";

const signal = new AbortController().signal;

function request(text: string, look = { id: "c0-1", y: 0 }): PartCheckRequest {
  const button = {
    id: look.id,
    role: "button",
    name: "Pay",
    actions: ["click" as const],
    source: "dom" as const,
    box: { x: 0, y: look.y, w: 1, h: 1 },
    locator: "pay",
  };
  const page = { url: "http://x/", title: "", text, digest: text };
  return { task: "Pay", parts: [], steps: [], page, candidates: [button], proofs: [] };
}

function checking() {
  const asked: string[] = [];
  const parts = new PartsAhead({
    check: async ({ page }) => {
      asked.push(page.text);
      return [];
    },
  });
  return { asked, parts };
}

describe("PartsAhead", () => {
  it("answers the next check of the same page, however often that was asked ahead", async () => {
    const { asked, parts } = checking();
    const first = parts.ask(request("Paid"), signal);
    expect(parts.ask(request("Paid", { id: "c0-2", y: 90 }), signal)).toBe(first);
    expect(parts.check(request("Paid", { id: "c0-3", y: 40 }), signal)).toBe(first);
    expect(asked).toEqual(["Paid"]);
  });

  it("answers no check twice, and none of a page that says something else", async () => {
    const { asked, parts } = checking();
    await parts.ask(request("Paid"), signal);
    await parts.check(request("Declined"), signal);
    await parts.check(request("Paid"), signal);
    await parts.check(request("Paid"), signal);
    expect(asked).toEqual(["Paid", "Declined", "Paid", "Paid"]);
  });
});
