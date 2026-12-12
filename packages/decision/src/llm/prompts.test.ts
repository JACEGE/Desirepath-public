import { describe, expect, it } from "vitest";
import { createFakeLanguageModel } from "../testing/FakeLanguageModel.js";
import { candidate, request } from "../testing/fixtures.js";
import { LlmDecisionModel } from "./LlmDecisionModel.js";
import { DECIDE_SYSTEM, DIALOG_GUIDANCE, VISION_SYSTEM } from "./prompts.js";
import { DEFAULT_THRESHOLDS } from "../thresholds.js";

describe("decision prompts", () => {
  it("tell the model that dismissing a blocking dialog is progress and how to report confidence", async () => {
    for (const system of [DECIDE_SYSTEM, VISION_SYSTEM]) {
      expect(system).toContain(DIALOG_GUIDANCE);
    }
    expect(DIALOG_GUIDANCE).toMatch(/cookie consent/);
    expect(DIALOG_GUIDANCE).toMatch(/valid progress/);
    expect(DIALOG_GUIDANCE).toMatch(/intermediate step .* high confidence/);
    let seen = "";
    const fake = createFakeLanguageModel((prompt) => {
      seen = prompt;
      return { candidateId: "c0", confidence: 0.9, reason: "r" };
    });
    const cookie = candidate("c0", "button", "Accept all cookies", ["click"]);
    await new LlmDecisionModel({ model: fake }).decide(
      request([cookie], "log in"),
      new AbortController().signal,
    );
    expect(seen).toContain("closes it (accept or dismiss) instead of answering null");
    expect(DEFAULT_THRESHOLDS.llm).toBe(0.4);
  });
});
