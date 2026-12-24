import { describe, expect, it } from "vitest";
import { toGoal, type Candidate, type PlanStep, type Ranker } from "@desirepath/core";
import { candidate } from "../testing/fixtures.js";
import { CascadeGrounder, type CascadeGrounderOptions } from "./CascadeGrounder.js";

const signal = new AbortController().signal;

const add = (id: string, context: string): Candidate => ({
  ...candidate(id, "button", "Add to cart", ["click"]),
  context,
});
const shop: Candidate[] = [
  add("c0", "Backpack $29.99"),
  add("c1", "Bike Light $9.99"),
  candidate("c2", "button", "Checkout", ["click"]),
  candidate("c3", "textbox", "Search", ["fill"]),
];

function ground(
  step: Partial<PlanStep> & { target: string },
  options: CascadeGrounderOptions = {},
  candidates = shop,
) {
  return new CascadeGrounder(options).ground(
    {
      step: { candidateId: null, kind: "click", ...step },
      goal: toGoal("buy"),
      candidates,
      history: [],
    },
    signal,
  );
}

const found = (candidateId: string) => ({ candidateId, confidence: 1, decidedBy: "llm" });

function ranker(scores: Record<string, number>, seen: string[][] = []): Ranker {
  return {
    score: async (req) => {
      seen.push(req.candidates.map((c) => c.id));
      return new Map(Object.entries(scores));
    },
  };
}

describe("CascadeGrounder", () => {
  it("takes the planned candidate", async () => {
    const step = { candidateId: "c1", target: "Add to cart (Bike Light)" };
    expect(await ground(step)).toEqual(found("c1"));
  });

  it("does not trust an id that now names something else", async () => {
    expect(await ground({ candidateId: "c0", target: "Checkout" })).toEqual(found("c2"));
  });

  it("finds a row's checkbox by the row's text, never another control of the row", async () => {
    const row = (id: string, role: string, context: string): Candidate => ({
      ...candidate(id, role, role === "button" ? "Delete" : "Toggle", ["click"]),
      context,
    });
    const rows = [
      row("c0", "checkbox", "buy milk"),
      row("c1", "button", "buy milk"),
      row("c2", "checkbox", "walk the dog"),
      row("c3", "button", "write report"),
    ];
    expect(await ground({ target: "walk the dog" }, {}, rows)).toEqual(found("c2"));
    expect(await ground({ target: "buy milk" }, {}, rows)).toEqual(found("c0"));
    expect(await ground({ target: "write report" }, {}, rows)).toBeNull();
  });

  it("matches a unique name, also by containment on whole words", async () => {
    expect(await ground({ target: "checkout" })).toEqual(found("c2"));
    expect(await ground({ target: "Checkout button" })).toEqual(found("c2"));
    expect(await ground({ target: "Check" })).toBeNull();
  });

  it("never takes a name that only shares words with the target", async () => {
    const cart = candidate("c0", "link", "Cart (1)", ["click"]);
    const single = [add("c1", "Backpack")];
    expect(await ground({ target: "Cart" }, {}, single)).toBeNull();
    expect(await ground({ target: "Add to cart" }, {}, [cart])).toBeNull();
    expect(await ground({ target: "Cart" }, {}, [cart, ...single])).toEqual(found("c0"));
  });

  it("disambiguates repeated names by context, never by position", async () => {
    expect(await ground({ target: "Add to cart (Bike Light $9.99)" })).toEqual(found("c1"));
    expect(await ground({ target: "Add to cart" })).toBeNull();
    expect(await ground({ target: "Add to cart - Fleece" })).toBeNull();
  });

  it("requires the kind", async () => {
    expect(await ground({ target: "Search" })).toBeNull();
    expect(await ground({ target: "Search", kind: "fill" })).toEqual(found("c3"));
  });

  it("presses the Enter step of the planned field", async () => {
    const enter = candidate("c3:enter", "textbox", "Search", ["press"]);
    const step = { candidateId: "c3", kind: "press" as const, target: "Search" };
    expect(await ground(step, {}, [...shop, enter])).toEqual(found("c3:enter"));
  });

  it("asks the ranker with the offered kind only and applies the threshold", async () => {
    const seen: string[][] = [];
    const sure = ranker({ c1: 0.9, c0: 0.05 }, seen);
    expect(await ground({ target: "Add to cart" }, { ranker: sure })).toEqual({
      candidateId: "c1",
      confidence: 0.9,
      decidedBy: "ranker",
    });
    expect(seen).toEqual([["c0", "c1", "c2"]]);
    expect(await ground({ target: "Add to cart" }, { ranker: ranker({ c1: 0.5 }) })).toBeNull();
  });

  it("logs a ranker error and returns null", async () => {
    const warnings: string[] = [];
    const broken: Ranker = { score: () => Promise.reject(new Error("down")) };
    const logger = { warn: (message: string) => void warnings.push(message) };
    expect(await ground({ target: "Pay" }, { ranker: broken, logger })).toBeNull();
    expect(warnings).toHaveLength(1);
  });

  it("gives the ranker the task next to the step's words", async () => {
    const seen: [string, string | undefined][] = [];
    const spy: Ranker = {
      score: async ({ goal, task }) => {
        seen.push([goal, task]);
        return new Map();
      },
    };
    await ground({ target: "pay" }, { ranker: spy });
    expect(seen).toEqual([["pay", "buy"]]);
  });
});
