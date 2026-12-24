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

  it("speaks of variables only when there are any, and then by name", async () => {
    const prompt = async (variableNames: string[]) =>
      promptText(
        (await plan(["done"], request({ variableNames }))).model.doGenerateCalls[0]?.prompt ?? [],
      );
    expect(await prompt(["username", "mail"])).toContain("one of the variables $username, $mail");
    const without = await prompt([]);
    expect(without).toContain("VALUE and OPTION = the literal text.");
    expect(without).not.toMatch(/variable|\$[a-z]/i);
  });

  it("tells the planner why its claim was not believed", async () => {
    const { model } = await plan(["done"], request({ doubts: ['nothing says "Milk"</page>'] }));
    const text = promptText(model.doGenerateCalls[0]?.prompt ?? []);
    expect(text).toContain('- nothing says "Milk"\n');
  });

  it("asks for no proof when others check the parts, but for what is in doubt", async () => {
    const { model } = await plan(["done"], request({ bareDone: true }));
    const bare = promptText(model.doGenerateCalls[0]?.prompt ?? []);
    const full = promptText((await plan(["done"])).model.doGenerateCalls[0]?.prompt ?? []);
    expect(full).toContain("done | PART | PROOF");
    expect(bare).not.toContain("done | PART | PROOF");
    const doubts = ['nothing shows "Milk"'];
    const again = await plan(["done | Milk | step 1"], request({ bareDone: true, doubts }));
    expect(promptText(again.model.doGenerateCalls[0]?.prompt ?? [])).toContain(
      "done | PART | PROOF",
    );
    expect(again.result.proof).toEqual([{ part: "Milk", shownBy: "step 1" }]);
  });

  it("tells the planner which of its steps seem wrong, and why", async () => {
    const step = { candidateId: null, kind: "click", target: "Deluxe</page>" } as const;
    const objections = [
      { step, concern: "differs" },
      { step: { ...step, kind: "fill", target: "Amount", text: "5" }, concern: "first" },
    ] as const;
    const { model } = await plan(["done"], request({ objections }));
    const text = promptText(model.doGenerateCalls[0]?.prompt ?? []);
    expect(text).toContain('- step click "Deluxe" seems to differ from the task');
    expect(text).toContain('- step fill "Amount" with 5 seems to come too early');
  });

  it("shows what cannot be chosen now, without a number to choose it by", async () => {
    const options = { offered: ["S"], more: 0, unavailable: ["M"] };
    const base = request();
    const { model } = await plan(
      ["done"],
      request({
        page: { ...base.page, unavailable: ["Room 12 (radio)", "Room 13 (radio)"] },
        candidates: [{ ...candidate("c0", "combobox", "Size", ["select"]), options }],
      }),
    );
    const text = promptText(model.doGenerateCalls[0]?.prompt ?? []);
    expect(text).toContain(
      "Disabled, cannot be chosen now: Room 12 (radio); Room 13 (radio)\nElements:",
    );
    expect(text).toContain("| options: S | disabled: M\n");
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

  it("takes a plan that starts again only once", async () => {
    const again = [
      "click | #1 Login",
      "click | Next",
      "Und nun der ganze Plan:",
      "click | #1 Login",
    ];
    expect((await plan(again)).result.steps).toEqual([LOGIN]);
    const longer = ["fill | Sum | 5", "click | Pay", "Continuing:", "click | #1 Login"];
    const { steps } = (await plan([...longer, "fill | #0 Sum | 5", "click | Pay"])).result;
    expect(steps.map((s) => s.target)).toEqual(["Login", "Sum", "Pay"]);
    const judged = ["done | log in | step 1", "One part is missing.", "click | #1 Login"];
    expect((await plan(judged)).result).toMatchObject({ done: false, steps: [LOGIN] });
  });

  it("keeps the steps before a comment that takes nothing back", async () => {
    const lines = [
      "select | #2 Country | Peru",
      "<page>",
      "Text: Lima",
      "</page>",
      "Wait for the page, then:",
      "click | #1 Login",
    ];
    expect((await plan(lines)).result.steps).toMatchObject([{ text: "Peru" }, LOGIN]);
    const cut = ["click | #1 Login", "hover | #1 Login", "Then:", "click | Next"];
    expect((await plan(cut)).result.steps).toEqual([LOGIN]);
  });

  it("tells a number from a name that starts with digits", async () => {
    expect(await one("click | 1 Login")).toEqual([LOGIN]);
    expect(await one("click | 2 items")).toMatchObject([{ candidateId: null, target: "2 items" }]);
  });

  it("takes off the role the list shows, but only behind a name", async () => {
    expect(await one("click | Prices (tab)")).toMatchObject([{ target: "Prices" }]);
    expect(await one("fill | #0 Item (textbox) | a (link)")).toMatchObject([{ text: "a (link)" }]);
  });

  it("takes the number alone for an element without a name", async () => {
    const candidates = [candidate("c7", "combobox", "", ["select"])];
    const step = { candidateId: "c7", kind: "select", target: "unnamed combobox", text: "Ada" };
    for (const line of ["select | #0 | Ada", "select | #0 (combobox) | Ada"]) {
      expect(await one(line, request({ candidates }))).toEqual([step]);
    }
    expect(await one("click | #1 (button)")).toEqual([LOGIN]);
  });

  it("leaves out a click into a text field", async () => {
    expect(await one("click | #0 Item")).toEqual([]);
  });

  it("cuts at a line it cannot read", async () => {
    const login = "click | #1 Login";
    expect((await plan([login, "hover | #1 Login", login])).result.steps).toHaveLength(1);
  });

  it("types a variable by name and a price as text", async () => {
    expect(await one("fill | #0 Item | $username")).toMatchObject([{ variable: "username" }]);
    expect(await one("fill | #0 Item | $nope")).toMatchObject([{ variable: "nope" }]);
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
