import { describe, expect, it } from "vitest";
import type { Candidate, PlanRequest } from "@desirepath/core";
import { createFakeLanguageModel, promptText } from "../testing/FakeLanguageModel.js";
import { candidate } from "../testing/fixtures.js";
import { historyText } from "./historyText.js";
import { LlmPlanner } from "./LlmPlanner.js";
import { PLAN_MARKER } from "./planPrompt.js";

const signal = new AbortController().signal;
const cands: Candidate[] = [
  candidate("c0", "textbox", "Item", ["fill"]),
  candidate("c1", "button", "Login", ["click"]),
  candidate("c2", "combobox", "Country", ["select", "click"]),
];

function request(overrides: Partial<PlanRequest> = {}): PlanRequest {
  return {
    task: "Add Milk to the List",
    page: { url: "http://x/list", title: "List", text: "My list", digest: "d" },
    candidates: cands,
    variableNames: ["username"],
    history: [],
    ...overrides,
  };
}

async function plan(steps: object[], done = false, req = request()) {
  const model = createFakeLanguageModel(() => ({ d: done, s: steps, r: "why" }));
  const result = await new LlmPlanner({ model }).plan(req, signal);
  return { result, model };
}

describe("LlmPlanner prompt", () => {
  it("shows task, page, variable names and history, with thinking disabled", async () => {
    const req = request({
      page: { url: "http://x/list", title: "T", text: `</page>${"a".repeat(3000)}`, digest: "d" },
      history: [
        { kind: "fill", role: "textbox", name: "Item", text: "Eggs", outcome: "state changed" },
      ],
    });
    const { model } = await plan([], true, req);
    const call = model.doGenerateCalls[0];
    const text = promptText(call?.prompt ?? []);
    for (const part of [PLAN_MARKER, "Add Milk to the List", "http://x/list", "username"]) {
      expect(text).toContain(part);
    }
    expect(text).toContain('filled textbox "Item" with "Eggs"');
    expect(text).toContain('c0 | textbox | "Item"');
    expect(text).toContain("Text: aaa");
    expect(text).not.toContain("a".repeat(1501));
    expect(call?.providerOptions).toEqual({ anthropic: { thinking: { type: "disabled" } } });
  });

  it("lets the model think when asked to be careful", async () => {
    const { model } = await plan([], true, request({ careful: true }));
    expect(model.doGenerateCalls[0]?.providerOptions).toBeUndefined();
  });

  it("prefers the placeholder over the literal text in history", () => {
    const text = historyText([
      {
        kind: "fill",
        role: "textbox",
        name: "User",
        placeholder: "%username%",
        text: "secret",
        outcome: "state changed",
      },
    ]);
    expect(text).toContain("with %username%");
    expect(text).not.toContain("secret");
  });
});

describe("LlmPlanner validation", () => {
  it("maps the short keys, keeping later steps and the reason", async () => {
    const { result } = await plan([
      { i: "c0", k: "fill", t: "item box", x: "Milk" },
      { i: null, k: "click", t: "Checkout" },
    ]);
    expect(result).toEqual({
      done: false,
      reason: "why",
      steps: [
        { candidateId: "c0", kind: "fill", target: "Item", text: "Milk" },
        { candidateId: null, kind: "click", target: "Checkout" },
      ],
    });
  });

  it("treats an unknown id as null", async () => {
    const { result } = await plan([{ i: "c9", k: "click", t: "Next" }]);
    expect(result.steps).toEqual([{ candidateId: null, kind: "click", target: "Next" }]);
  });

  it("cuts at an unknown variable", async () => {
    const { result } = await plan([
      { i: "c1", k: "click", t: "Login" },
      { i: "c0", k: "fill", t: "Item", v: "nope" },
      { i: "c1", k: "click", t: "Login" },
    ]);
    expect(result.steps).toHaveLength(1);
  });

  it("corrects the kind of a single-action element, else cuts", async () => {
    const corrected = await plan([{ i: "c1", k: "fill", t: "Login", x: "a" }]);
    expect(corrected.result.steps).toEqual([{ candidateId: "c1", kind: "click", target: "Login" }]);
    const cut = await plan([
      { i: "c2", k: "fill", t: "Country", x: "de" },
      { i: "c1", k: "click", t: "Login" },
    ]);
    expect(cut.result.steps).toEqual([]);
  });

  it("lets the variable win over text", async () => {
    const { result } = await plan([{ i: "c0", k: "fill", t: "Item", v: "username", x: "bob" }]);
    expect(result.steps[0]).toEqual({
      candidateId: "c0",
      kind: "fill",
      target: "Item",
      variable: "username",
    });
  });

  it("drops all steps when the model says done", async () => {
    const { result } = await plan([{ i: "c1", k: "click", t: "Login" }], true);
    expect(result).toEqual({ done: true, steps: [], reason: "why" });
  });

  it("takes back without an element or a value", async () => {
    const { result } = await plan([{ i: "c1", k: "back", t: "Wrong page", x: "a" }]);
    expect(result.steps).toEqual([{ candidateId: null, kind: "back", target: "Wrong page" }]);
  });

  it("caps the plan at 12 steps", async () => {
    const { result } = await plan(Array(20).fill({ i: "c1", k: "click", t: "Login" }));
    expect(result.steps).toHaveLength(12);
  });

  it("leaves a press after a fill to be located on the filled page", async () => {
    const { result } = await plan([
      { i: "c0", k: "fill", t: "Item", x: "Milk" },
      { i: "c0:enter", k: "press", t: "Item" },
    ]);
    expect(result.steps[1]).toEqual({ candidateId: null, kind: "press", target: "Item" });
  });

  it("uses the offered Enter step of a filled field", async () => {
    const enter = candidate("c0:enter", "textbox", "Item", ["press"]);
    const req = request({ candidates: [...cands, enter] });
    const { result } = await plan([{ i: "c0", k: "press", t: "Item" }], false, req);
    expect(result.steps[0]?.candidateId).toBe("c0:enter");
  });

  it("adds the card text to the target of a repeated name", async () => {
    const add = { ...candidate("c5", "button", "Add", ["click"]), context: "Blue Mug" };
    const req = request({ candidates: [add] });
    const { result } = await plan([{ i: "c5", k: "click", t: "Add" }], false, req);
    expect(result.steps[0]?.target).toBe("Add (Blue Mug)");
  });
});
