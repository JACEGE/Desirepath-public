import type { Candidate, PlanRequest } from "@desirepath/core";
import { LlmPlanner } from "../llm/LlmPlanner.js";
import { createFakeLanguageModel } from "./FakeLanguageModel.js";
import { candidate } from "./fixtures.js";

const signal = new AbortController().signal;
export const cands: Candidate[] = [
  candidate("c0", "textbox", "Item", ["fill"]),
  candidate("c1", "button", "Login", ["click"]),
  candidate("c2", "combobox", "Country", ["select", "click"]),
];

export function request(overrides: Partial<PlanRequest> = {}): PlanRequest {
  return {
    task: "Add Milk to the List",
    page: { url: "http://x/list", title: "List", text: "My list", digest: "d" },
    candidates: cands,
    variableNames: ["username"],
    history: [],
    ...overrides,
  };
}

export async function plan(lines: string[], req = request()) {
  const model = createFakeLanguageModel(() => lines.join("\n"));
  const result = await new LlmPlanner({ model }).plan(req, signal);
  return { result, model };
}
