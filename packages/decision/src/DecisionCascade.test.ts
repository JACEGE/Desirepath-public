import { describe, expect, it } from "vitest";
import type { DecisionModel, DecisionResult } from "@desirepath/core";
import { DecisionCascade } from "./DecisionCascade.js";
import { request } from "./testing/fixtures.js";

const never = new AbortController().signal;
const model = (r: DecisionResult | Error): DecisionModel => ({
  decide: async () => {
    if (r instanceof Error) throw r;
    return r;
  },
});
const choice = (confidence: number, decidedBy: "ranker" | "llm" = "llm"): DecisionResult => ({
  kind: "choice",
  candidateId: "c1",
  confidence,
  decidedBy,
});

describe("DecisionCascade", () => {
  it("falls through low confidence, none and errors, logging each", async () => {
    const logs: string[] = [];
    const cascade = new DecisionCascade({
      logger: { warn: (m) => logs.push(m) },
      rungs: [
        { name: "ranker", model: model(choice(0.79, "ranker")) },
        { name: "ranker", model: model(new Error("boom")) },
        { name: "llm", model: model({ kind: "none", reason: "nothing" }) },
        { name: "llm", model: model(choice(0.9)) },
      ],
    });
    const result = await cascade.decide(request([]), never);
    expect(result).toMatchObject({ kind: "choice", decidedBy: "llm" });
    expect(logs).toHaveLength(3);
  });

  it("stops at the first confident rung", async () => {
    let asked = 0;
    const second: DecisionModel = {
      decide: async () => {
        asked++;
        return choice(1);
      },
    };
    const cascade = new DecisionCascade({
      rungs: [
        { name: "ranker", model: model(choice(0.8, "ranker")) },
        { name: "llm", model: second },
      ],
    });
    expect(await cascade.decide(request([]), never)).toMatchObject({ decidedBy: "ranker" });
    expect(asked).toBe(0);
  });

  it("returns none with all reasons when every rung fails", async () => {
    const cascade = new DecisionCascade({
      rungs: [
        { name: "llm", model: model({ kind: "none", reason: "unsure" }) },
        { name: "llm", model: model(new Error("down")) },
      ],
    });
    const result = await cascade.decide(request([]), never);
    expect(result).toMatchObject({ kind: "none" });
    expect(result.kind === "none" && result.reason).toContain("unsure");
    expect(result.kind === "none" && result.reason).toContain("down");
  });
});
