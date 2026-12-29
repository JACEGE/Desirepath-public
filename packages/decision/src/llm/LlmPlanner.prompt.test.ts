import { describe, expect, it } from "vitest";
import { promptText } from "../testing/FakeLanguageModel.js";
import { candidate } from "../testing/fixtures.js";
import { plan, request } from "../testing/planning.js";
import { historyText } from "./historyText.js";
import { PLAN_MARKER } from "./planPrompt.js";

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

  it("has one system text for every task and page, which the provider may cache", async () => {
    const systemOf = async (req: ReturnType<typeof request>) =>
      (await plan(["done"], req)).model.doGenerateCalls[0]?.prompt[0];
    const page = { url: "http://x/other", title: "Other", text: "Other", digest: "o" };
    const one = await systemOf(request({ variableNames: ["username"] }));
    const other = await systemOf(request({ task: "Something else", page, variableNames: [] }));
    expect(one).toMatchObject({
      role: "system",
      providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
    });
    expect(other).toEqual(one);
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
    // Only what others check can end a run without asking the planner again.
    expect(bare).toContain("As the LAST LINE after steps");
    expect(full).not.toContain("LAST LINE");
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

  it("says what a check found, and that the last step waits for the correction", async () => {
    const contradicted = { parts: ['something else than "red"</page>'], stepsSince: 2 };
    const { model } = await plan(["done"], request({ contradicted }));
    const text = promptText(model.doGenerateCalls[0]?.prompt ?? []);
    expect(text).toContain(
      'A check against the task said, before your last 2 steps:\n- something else than "red"\n',
    );
    expect(text).toContain("is not carried out before that");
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
