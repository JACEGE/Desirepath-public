import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { toGoal } from "@desirepath/core";
import { JsonlDecisionRecorder } from "../JsonlDecisionRecorder.js";
import { createFakeLanguageModel, promptText } from "../testing/FakeLanguageModel.js";
import { candidate, request } from "../testing/fixtures.js";
import { LlmDecisionModel } from "./LlmDecisionModel.js";
import { LlmGoalJudge } from "./LlmGoalJudge.js";
import { LlmTextFiller } from "./LlmTextFiller.js";

const signal = new AbortController().signal;
const cands = [
  candidate("c0", "textbox", "Email", ["fill"]),
  candidate("c1", "button", "Go", ["click"]),
];

describe("LlmDecisionModel", () => {
  it("returns the chosen candidate", async () => {
    const fake = createFakeLanguageModel(() => ({
      candidateId: "c1",
      confidence: 0.9,
      reason: "r",
    }));
    const result = await new LlmDecisionModel({ model: fake }).decide(request(cands), signal);
    expect(result).toEqual({
      kind: "choice",
      candidateId: "c1",
      confidence: 0.9,
      decidedBy: "llm",
    });
    expect(fake.doGenerateCalls).toHaveLength(1);
  });

  it("maps null and unknown ids to none", async () => {
    const nullModel = createFakeLanguageModel(() => ({
      candidateId: null,
      confidence: 0,
      reason: "x",
    }));
    expect(
      (await new LlmDecisionModel({ model: nullModel }).decide(request(cands), signal)).kind,
    ).toBe("none");
    const bad = createFakeLanguageModel(() => ({ candidateId: "zzz", confidence: 1, reason: "x" }));
    expect((await new LlmDecisionModel({ model: bad }).decide(request(cands), signal)).kind).toBe(
      "none",
    );
  });

  it("rejects malformed model output (Zod)", async () => {
    const fake = createFakeLanguageModel(() => ({ nope: true }));
    await expect(
      new LlmDecisionModel({ model: fake }).decide(request(cands), signal),
    ).rejects.toThrow();
  });
});

describe("LlmDecisionModel with a marked screenshot (rung 4)", () => {
  const vision = [
    { ...candidate("v0", "unknown", "region abcdefgh", ["click"]), source: "vision" as const },
    { ...candidate("v1", "unknown", "region zzyyxxww", ["click"]), source: "vision" as const },
  ];
  const req = {
    ...request(vision),
    history: [
      {
        kind: "click" as const,
        role: "unknown",
        name: "",
        at: "x=44,y=44",
        outcome: "state changed" as const,
      },
    ],
    screenshot: { png: new Uint8Array([1, 2, 3]), marks: { 1: "v0", 2: "v1" } },
  };
  const ask = async (mark: unknown) => {
    const fake = createFakeLanguageModel(() => ({ mark, confidence: 0.4, reason: "r" }));
    return { fake, result: await new LlmDecisionModel({ model: fake }).decide(req, signal) };
  };

  it("sends the image, history and marks only: no ids, no region names", async () => {
    const { fake, result } = await ask(2);
    expect(result).toEqual({
      kind: "choice",
      candidateId: "v1",
      confidence: 0.4,
      decidedBy: "vision",
    });
    const sent = JSON.stringify(fake.doGenerateCalls[0]?.prompt);
    expect(sent).toContain('"type":"file"');
    expect(sent).toContain("- mark 2 | actions: click");
    expect(sent).toContain("clicked element at x=44,y=44 -> state changed");
    for (const hidden of ["abcdefgh", "zzyyxxww", "v0", "v1"]) expect(sent).not.toContain(hidden);
  });

  it("returns the model's own description of the chosen element as the label", async () => {
    const fake = createFakeLanguageModel(() => ({
      mark: 2,
      element: "  red color swatch ",
      confidence: 0.8,
      reason: "r",
    }));
    const result = await new LlmDecisionModel({ model: fake }).decide(req, signal);
    expect(result).toMatchObject({ candidateId: "v1", label: "red color swatch" });
  });

  it("maps numbers, numeric strings, ids and region names leniently", async () => {
    for (const answer of [1, "1", "mark 1", "#1", "v0", "abcdefgh", "region abcdefgh"]) {
      expect((await ask(answer)).result, String(answer)).toMatchObject({ candidateId: "v0" });
    }
  });

  it("rejects null and truly unknown answers", async () => {
    for (const answer of [null, 9, "nope"]) {
      expect((await ask(answer)).result.kind, String(answer)).toBe("none");
    }
  });
});

describe("LlmGoalJudge", () => {
  it("parses the verdict", async () => {
    const fake = createFakeLanguageModel(() => ({ done: true, reason: "dashboard" }));
    expect(
      await new LlmGoalJudge({ model: fake }).judge({ goal: "g", candidates: cands }, signal),
    ).toEqual({
      done: true,
      reason: "dashboard",
    });
  });
});

describe("LlmTextFiller", () => {
  const goal = toGoal("log in");
  const variables = { email: "a@b.c", password: "s3cret" };

  it("resolves variables by field name without calling the LLM", async () => {
    const fake = createFakeLanguageModel(() => ({ variable: null, value: "x" }));
    const filler = new LlmTextFiller({ model: fake });
    const email = await filler.resolve(
      { field: cands[0] ?? candidate("c0", "textbox", "Email", ["fill"]), goal, variables },
      signal,
    );
    expect(email).toEqual({ value: "a@b.c", placeholder: "%email%", usedLlm: false });
    const pw = candidate("c2", "textbox", "Passwort", ["fill"]);
    expect(await filler.valueFor(pw, goal, variables)).toBe("s3cret");
    expect(fake.doGenerateCalls).toHaveLength(0);
  });

  it("asks the LLM only with variable names, and falls back to a literal without placeholder", async () => {
    const fake = createFakeLanguageModel(() => ({ variable: null, value: "Berlin" }));
    const city = candidate("c3", "textbox", "City", ["fill"]);
    const out = await new LlmTextFiller({ model: fake }).resolve(
      { field: city, goal, variables },
      signal,
    );
    expect(out).toEqual({ value: "Berlin", usedLlm: true });
    const sent = JSON.stringify(fake.doGenerateCalls[0]?.prompt);
    expect(sent).toContain("email");
    expect(sent).not.toContain("s3cret");
  });

  it("does not speak of variables when there are none", async () => {
    const fake = createFakeLanguageModel(() => ({ variable: null, value: "Berlin" }));
    const field = candidate("c3", "textbox", "City", ["fill"]);
    await new LlmTextFiller({ model: fake }).resolve({ field, goal, variables: {} }, signal);
    expect(promptText(fake.doGenerateCalls[0]?.prompt ?? [])).not.toContain("Variables:");
  });

  it("lets the LLM pick a variable by name", async () => {
    const fake = createFakeLanguageModel(() => ({ variable: "email", value: null }));
    const field = candidate("c4", "textbox", "Your address", ["fill"]);
    const out = await new LlmTextFiller({ model: fake }).resolve(
      { field, goal, variables },
      signal,
    );
    expect(out).toEqual({ value: "a@b.c", placeholder: "%email%", usedLlm: true });
  });
});

describe("JsonlDecisionRecorder", () => {
  it("appends validated records as JSON lines", async () => {
    const dir = await mkdtemp(join(tmpdir(), "dp-dec-"));
    const file = join(dir, "sub", "d.jsonl");
    const recorder = new JsonlDecisionRecorder(file);
    const record = {
      state: { version: 1 as const, origin: "http://x", hash: "h" },
      goal: "log in",
      candidates: cands,
      chosenId: "c1",
      decidedBy: "llm" as const,
      confidence: 0.9,
    };
    await recorder.record(record);
    await recorder.record(record);
    const lines = (await readFile(file, "utf8")).trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({ chosenId: "c1" });
    await expect(recorder.record({ ...record, chosenId: "" })).rejects.toThrow();
  });
});
