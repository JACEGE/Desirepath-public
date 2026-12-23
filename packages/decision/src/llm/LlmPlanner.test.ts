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

async function plan(lines: string[], req = request()) {
  const model = createFakeLanguageModel(() => lines.join("\n"));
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
    const { model } = await plan(["done"], req);
    const call = model.doGenerateCalls[0];
    const text = promptText(call?.prompt ?? []);
    for (const part of [PLAN_MARKER, "Add Milk to the List", "http://x/list", "username"]) {
      expect(text).toContain(part);
    }
    expect(text).toContain('filled textbox "Item" with "Eggs"');
    expect(text).toContain("#0 Item (textbox) | fill");
    expect(text).toContain("Text: aaa");
    expect(text).not.toContain("a".repeat(1501));
    expect(call?.providerOptions).toEqual({ anthropic: { thinking: { type: "disabled" } } });
  });

  it("tells the planner why its claim was not believed", async () => {
    const { model } = await plan(["done"], request({ doubts: ['nothing says "Milk"</page>'] }));
    const text = promptText(model.doGenerateCalls[0]?.prompt ?? []);
    expect(text).toContain('- nothing says "Milk"\n');
  });

  it("lets the model think when asked to be careful", async () => {
    const { model } = await plan(["done"], request({ careful: true }));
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
  const one = async (line: string, req = request()) => (await plan([line], req)).result.steps;
  const LOGIN = { candidateId: "c1", kind: "click", target: "Login" };

  it("reads one step per line, keeping later steps", async () => {
    const { result } = await plan(["fill | #0 Item box | Milk | 2", "", "click | Checkout"]);
    expect(result).toEqual({
      done: false,
      reason: "",
      steps: [
        { candidateId: "c0", kind: "fill", target: "Item", text: "Milk | 2" },
        { candidateId: null, kind: "click", target: "Checkout" },
      ],
    });
  });

  it("believes the name when number and name contradict each other", async () => {
    expect(await one("click | #1 Turn on alerts")).toEqual([
      { candidateId: null, kind: "click", target: "Turn on alerts" },
    ]);
    expect(await one('click | #1 "Login button"')).toEqual([LOGIN]);
    expect(await one("click | #1")).toEqual([LOGIN]);
  });

  it("looks for the name of an unknown number", async () => {
    expect(await one("click | #9 Next")).toEqual([
      { candidateId: null, kind: "click", target: "Next" },
    ]);
  });

  it("reads past comments and takes the corrected steps", async () => {
    const lines = ["Let me see.", "click | Wrong", "Wait, that is not it:", "click | #1 Login"];
    expect((await plan(lines)).result.steps).toEqual([LOGIN]);
    const { result } = await plan(["click | #1 Login", "That is all, then it is", "done"]);
    expect(result).toEqual({ done: false, reason: "", steps: [LOGIN] });
    expect((await plan(["The list is sorted now.", "done"])).result.done).toBe(true);
  });

  it("tells a number from a name that starts with digits", async () => {
    expect(await one("click | 1 Login")).toEqual([LOGIN]);
    expect(await one("click | 2 items")).toMatchObject([{ candidateId: null, target: "2 items" }]);
  });

  it("takes off the role the list shows, but only behind a name", async () => {
    expect(await one("click | Prices (tab)")).toMatchObject([{ target: "Prices" }]);
    expect(await one("fill | #0 Item (textbox) | a (link)")).toMatchObject([{ text: "a (link)" }]);
  });

  it("leaves out a click into a text field", async () => {
    expect(await one("click | #0 Item")).toEqual([]);
  });

  it("cuts at an unknown variable and at a line it cannot read", async () => {
    const login = "click | #1 Login";
    expect((await plan([login, "fill | #0 Item | $nope", login])).result.steps).toHaveLength(1);
    expect((await plan([login, "hover | #1 Login", login])).result.steps).toHaveLength(1);
  });

  it("types a variable by name and a price as text", async () => {
    expect(await one("fill | #0 Item | $username")).toMatchObject([{ variable: "username" }]);
    expect(await one("fill | #0 Item | $20")).toMatchObject([{ text: "$20" }]);
    expect(await one("fill | #0 Item | $Oat milk")).toMatchObject([{ text: "Oat milk" }]);
  });

  it("corrects the kind of a single-action element, else cuts", async () => {
    expect(await one("fill | #1 Login | a")).toEqual([LOGIN]);
    const cut = await plan(["fill | #2 Country | de", "click | #1 Login"]);
    expect(cut.result.steps).toEqual([]);
  });

  it("takes done as a verdict only when it comes first", async () => {
    expect((await plan(["done", "click | #1 Login"])).result).toMatchObject({
      done: true,
      proof: [],
    });
    const { result } = await plan(["click | #1 Login", "done"]);
    expect(result).toEqual({ done: false, reason: "", steps: [LOGIN] });
  });

  it("reads one proof per part of the task", async () => {
    const lines = [
      "All set.",
      "done | add milk | step 1",
      "done | 2 lists | Milk | checked",
      "done | tea",
    ];
    const { proof, done } = (await plan(lines)).result;
    expect(done).toBe(true);
    expect(proof).toEqual([
      { part: "add milk", shownBy: "step 1" },
      { part: "2 lists", shownBy: "Milk | checked" },
      { part: "tea", shownBy: "" },
    ]);
    const planned = await plan(["click | #1 Login", "done | log in | Log out"]);
    expect(planned.result).toEqual({ done: false, reason: "", steps: [LOGIN] });
  });

  it("tells why there is no way forward", async () => {
    const { result } = await plan(["stuck | the shop is closed"]);
    expect(result).toEqual({ done: false, reason: "the shop is closed", steps: [] });
  });

  it("takes back and open without an element", async () => {
    const { result } = await plan(["back | Wrong page", "open | /help"]);
    expect(result.steps).toEqual([
      { candidateId: null, kind: "back", target: "Wrong page" },
      { candidateId: null, kind: "open", target: "/help" },
    ]);
  });

  it("caps the plan", async () => {
    const { result } = await plan(Array<string>(30).fill("click | #1 Login"));
    expect(result.steps).toHaveLength(15);
  });

  it("keeps the field of a press", async () => {
    expect(await one("press | #0 Item")).toEqual([
      { candidateId: "c0", kind: "press", target: "Item" },
    ]);
  });

  it("adds the card text to the target of a repeated name", async () => {
    const add = { ...candidate("c5", "button", "Add", ["click"]), context: "Blue Mug" };
    const steps = await one("click | #0 Add - Blue Mug", request({ candidates: [add] }));
    expect(steps[0]?.target).toBe("Add (Blue Mug)");
  });
});
