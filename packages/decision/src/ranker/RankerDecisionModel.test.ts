import type { Ranker } from "@desirepath/core";
import { describe, expect, it } from "vitest";
import { DecisionCascade } from "../DecisionCascade.js";
import { candidate, request } from "../testing/fixtures.js";
import { RankerDecisionModel } from "./RankerDecisionModel.js";

const cands = [
  candidate("a", "button", "Go", ["click"]),
  candidate("b", "link", "Cart", ["click"]),
];
const signal = new AbortController().signal;
const ranker = (m: Record<string, number>): Ranker => ({
  score: async () => new Map(Object.entries(m)),
});

describe("RankerDecisionModel", () => {
  it("picks argmax with probability as confidence", async () => {
    const r = await new RankerDecisionModel(ranker({ a: 0.2, b: 0.75 })).decide(
      request(cands),
      signal,
    );
    expect(r).toEqual({ kind: "choice", candidateId: "b", confidence: 0.75, decidedBy: "ranker" });
  });

  it("returns none for no candidates and for none-dominated maps", async () => {
    const m = new RankerDecisionModel(ranker({ a: 0.1, b: 0.1 }));
    expect((await m.decide(request([]), signal)).kind).toBe("none");
    expect((await m.decide(request(cands), signal)).kind).toBe("none");
    const empty = new RankerDecisionModel(ranker({}));
    expect((await empty.decide(request(cands), signal)).kind).toBe("none");
  });

  it("falls through the cascade below threshold and on ranker errors", async () => {
    const llm = {
      decide: async () => ({
        kind: "choice" as const,
        candidateId: "a",
        confidence: 0.9,
        decidedBy: "llm" as const,
      }),
    };
    const failing: Ranker = { score: async () => Promise.reject(new Error("boom")) };
    for (const r of [ranker({ a: 0.5, b: 0.4 }), failing]) {
      const cascade = new DecisionCascade({
        rungs: [
          { name: "ranker", model: new RankerDecisionModel(r) },
          { name: "llm", model: llm },
        ],
      });
      expect(await cascade.decide(request(cands), signal)).toMatchObject({ decidedBy: "llm" });
    }
  });
});
