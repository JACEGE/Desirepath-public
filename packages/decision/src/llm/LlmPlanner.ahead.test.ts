import type { PlanRequest } from "@desirepath/core";
import { describe, expect, it } from "vitest";
import { createFakeLanguageModel } from "../testing/FakeLanguageModel.js";
import { cands, request } from "../testing/planning.js";
import { LlmPlanner } from "./LlmPlanner.js";

describe("a question put ahead", () => {
  const ahead = async (later: PlanRequest) => {
    const model = createFakeLanguageModel(() => "fill | #0 Item | Milk");
    const planner = new LlmPlanner({ model });
    const asked = planner.ahead(request(), new AbortController().signal);
    return { plan: await asked(later), calls: model.doGenerateCalls.length };
  };
  const renamed = cands.map((c) => ({ ...c, id: `later-${c.id}`, box: { ...c.box, y: 900 } }));

  it("serves a request that reads the same, with the elements of that one", async () => {
    const { plan, calls } = await ahead(request({ candidates: renamed }));
    expect(plan?.steps).toMatchObject([{ kind: "fill", candidateId: "later-c0", text: "Milk" }]);
    expect(calls).toBe(1);
  });

  it.each<[string, Partial<PlanRequest>]>([
    ["the page says something else", { page: { ...request().page, text: "My new list" } }],
    ["the planner should think longer", { careful: true }],
    ["another rule for done holds", { bareDone: true }],
  ])("serves no other: %s", async (_, change) => {
    expect((await ahead(request(change))).plan).toBeUndefined();
  });
});
