import { describe, expect, it } from "vitest";
import type { Candidate, DecisionModel, DecisionRequest } from "@desirepath/core";
import { toGoal } from "@desirepath/core";
import { TextRungModel } from "./TextRungModel.js";

const base = { actions: ["click" as const], locator: "x" };
const link: Candidate = {
  ...base,
  id: "c0",
  role: "link",
  name: "Continue",
  box: { x: 10, y: 10, w: 80, h: 20 },
  source: "dom",
};
const region: Candidate = {
  ...base,
  id: "v0",
  role: "unknown",
  name: "region abcdefgh",
  box: { x: 40, y: 80, w: 200, h: 50 },
  source: "vision",
  locator: "xy=140,105",
};
const signal = new AbortController().signal;

function request(candidates: Candidate[]): DecisionRequest {
  return { goal: toGoal("pay"), state: { version: 1, origin: "http://x", hash: "h" }, candidates };
}

function inner(id: string, confidence: number) {
  const seen: Candidate[][] = [];
  const model: DecisionModel = {
    decide: async (req) => {
      seen.push(req.candidates);
      return { kind: "choice", candidateId: id, confidence, decidedBy: "llm" };
    },
  };
  return { model, seen };
}

describe("TextRungModel", () => {
  it("answers none without a model call when there is no DOM candidate", async () => {
    const { model, seen } = inner("v0", 0.9);
    const result = await new TextRungModel(model).decide(request([region]), signal);
    expect(result).toMatchObject({ kind: "none" });
    expect(seen).toHaveLength(0);
  });

  it("shows visual candidates by position, size and nearby DOM text", async () => {
    const { model, seen } = inner("c0", 0.9);
    const result = await new TextRungModel(model).decide(request([link, region]), signal);
    expect(result).toMatchObject({ kind: "choice", candidateId: "c0" });
    expect(seen[0]?.map((c) => c.name)).toEqual([
      "Continue",
      'unlabeled clickable region at x=140,y=105 size 200x50 near text "Continue"',
    ]);
  });

  it("escalates (none) when the visual candidate is chosen", async () => {
    const result = await new TextRungModel(inner("v0", 0.95).model).decide(
      request([link, region]),
      signal,
    );
    expect(result).toMatchObject({ kind: "none", reason: expect.stringContaining("escalating") });
  });

  it("escalates an unsure DOM choice only when visual candidates exist", async () => {
    const unsure = new TextRungModel(inner("c0", 0.5).model);
    expect(await unsure.decide(request([link, region]), signal)).toMatchObject({ kind: "none" });
    expect(await unsure.decide(request([link]), signal)).toMatchObject({ kind: "choice" });
    const sure = new TextRungModel(inner("c0", 0.8).model);
    expect(await sure.decide(request([link, region]), signal)).toMatchObject({ kind: "choice" });
  });
});
