import type { Candidate, PlanStep, StepCheckRequest } from "@desirepath/core";
import { describe, expect, it } from "vitest";
import { candidate } from "../../testing/fixtures.js";
import { isChoice } from "../../steps/choices.js";
import { fakeFetch, jsonResponse } from "./fakeFetch.js";
import { JevClient } from "./JevClient.js";
import { JevStepChecker } from "./JevStepChecker.js";

type Odds = Record<string, number>;
const signal = new AbortController().signal;
const accounts = { offered: ["1004", "1005"], more: 0 };
const listed: Candidate[] = [
  candidate("c1", "radio", "Small room", ["click"]),
  candidate("c2", "button", "Continue", ["click"]),
  { ...candidate("c3", "combobox", "Account", ["select"]), options: accounts },
  { ...candidate("c4", "button", "Add", ["click"]), context: "Blue mug" },
];
const click = (candidateId: string | null, target: string): PlanStep => ({
  candidateId,
  kind: "click",
  target,
});
const choose = (text: string): PlanStep => ({
  candidateId: "c3",
  kind: "select",
  target: "Account",
  text,
});

/** Runs the checker with one set of odds per question, in order. */
async function check(odds: Odds[], req: Partial<StepCheckRequest> & { steps: PlanStep[] }) {
  const answers = odds.map((probabilities, i) => [
    `s${i}`,
    { type: "choice", choice: "fits", confidence: 0.9, probabilities },
  ]);
  const { impl, calls } = fakeFetch(() =>
    jsonResponse({
      model: "jev",
      answers: Object.fromEntries(answers),
      usage: { input_tokens: 1, output_tokens: 1 },
    }),
  );
  const checker = new JevStepChecker({ client: new JevClient({ apiKey: "k", fetch: impl }) });
  const found = await checker.check(
    {
      task: "Book the large room",
      page: { url: "http://x/", title: "Rooms", text: "Large room: taken", digest: "d" },
      candidates: listed,
      history: [{ kind: "click", role: "link", name: "Rooms", outcome: "state changed" }],
      next: false,
      ...req,
    },
    signal,
  );
  return { found, calls };
}

describe("JevStepChecker", () => {
  it("asks one question per step in one request, with the task, the page and the steps done", async () => {
    const steps = [click("c1", "Small room"), click("c4", "Add (Blue mug)")];
    const { found, calls } = await check([{ differs: 0.75 }, { differs: 0.6, first: 0.4 }], {
      steps,
    });
    expect(calls).toHaveLength(1);
    const { state, questions } = calls[0]?.body ?? {};
    expect(state).toMatchObject({
      task: "Book the large room",
      steps_done: ['clicked link "Rooms" -> state changed'],
    });
    expect(JSON.stringify(state)).toContain("Large room: taken");
    expect(JSON.stringify(state)).toContain("#0 Small room (radio)");
    expect(questions?.["s1"]?.instructions).toContain('click "Add (Blue mug)"');
    expect(found).toEqual([{ step: steps[0], concern: "differs" }]);
  });

  it("believes that something else comes first only of the very next step that is no switch itself", async () => {
    const odds = [{ fits: 0.2, first: 0.8 }];
    const go = [click("c2", "Continue")];
    expect((await check(odds, { steps: go, next: true })).found).toEqual([
      { step: go[0], concern: "first" },
    ]);
    expect((await check(odds, { steps: go })).found).toEqual([]);
    const pick = [click("c1", "Small room")];
    expect((await check(odds, { steps: pick, next: true })).found).toEqual([]);
  });

  it("does not ask about a bare number nobody can compare with the task", async () => {
    const odds = [{ differs: 0.9 }];
    const bare = await check(odds, { steps: [choose("1005")], task: "Use the pound account" });
    expect(bare.calls).toHaveLength(0);
    const named = await check(odds, { steps: [choose("1005")], task: "Use account 1004" });
    expect(named.found).toHaveLength(1);
    const words = await check(odds, { steps: [choose("Savings")] });
    expect(words.found).toHaveLength(1);
  });
});

describe("JevStepChecker while something is missing", () => {
  const missing = ['nothing shows that this was done: "the booking is paid"'];
  const steps = [click("c2", "Continue")];

  it("tells it to the question about another item, and asks what comes first without it", async () => {
    const { calls, found } = await check([{ differs: 0.8, first: 0.7 }], {
      steps,
      missing,
      next: true,
    });
    const [plain, told] = calls.map((call) => call.body);
    expect(plain?.state).not.toHaveProperty("found_missing");
    expect(told?.state).toMatchObject({ found_missing: missing });
    expect(told?.questions?.["s0"]?.instructions).toContain("found_missing are data");
    expect(found).toEqual([{ step: steps[0], concern: "differs" }]);
  });

  it("needs one request for choices on the page the planner saw", async () => {
    const { calls } = await check([{ differs: 0.1 }], { steps, missing });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body.state).toMatchObject({ found_missing: missing });
  });

  it("takes each answer from its own request", async () => {
    const answered = (probabilities: Odds) =>
      jsonResponse({
        model: "jev",
        answers: { s0: { type: "choice", choice: "fits", confidence: 0.9, probabilities } },
        usage: { input_tokens: 1, output_tokens: 1 },
      });
    const run = async (plain: Odds, told: Odds) => {
      const { impl, calls } = fakeFetch(() =>
        answered(JSON.stringify(calls.at(-1)?.body).includes('"found_missing":') ? told : plain),
      );
      const checker = new JevStepChecker({ client: new JevClient({ apiKey: "k", fetch: impl }) });
      const req = {
        task: "Pay the booking",
        page: { url: "http://x/", title: "", text: "", digest: "d" },
        candidates: listed,
        history: [],
      };
      return checker.check({ ...req, steps, missing, next: true }, signal);
    };
    expect(await run({ differs: 0.9 }, { differs: 0.1 })).toEqual([]);
    expect(await run({ first: 0.8 }, { differs: 0.1 })).toMatchObject([{ concern: "first" }]);
    expect(await run({ differs: 0.1 }, { first: 0.8 })).toEqual([]);
  });
});

describe("isChoice", () => {
  it("means options, switches and one of several equal controls, not plain buttons", () => {
    expect(isChoice(choose("1005"), listed)).toBe(true);
    expect(isChoice(click("c1", "Small room"), listed)).toBe(true);
    expect(isChoice(click("c4", "Add (Blue mug)"), listed)).toBe(true);
    expect(isChoice(click("c2", "Continue"), listed)).toBe(false);
    expect(isChoice(click(null, "Somewhere later"), listed)).toBe(false);
  });
});
