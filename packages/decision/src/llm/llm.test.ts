import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { toGoal } from "@desirepath/core";
import { JsonlDecisionRecorder } from "../JsonlDecisionRecorder.js";
import { createFakeLanguageModel } from "../testing/FakeLanguageModel.js";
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

  it("sends the screenshot as an image part and reports vision", async () => {
    const fake = createFakeLanguageModel(() => ({
      candidateId: "c0",
      confidence: 0.9,
      reason: "r",
    }));
    const req = {
      ...request(cands),
      screenshot: { png: new Uint8Array([1, 2, 3]), marks: { 1: "c0" } },
    };
    const result = await new LlmDecisionModel({ model: fake }).decide(req, signal);
    expect(result).toMatchObject({ decidedBy: "vision" });
    expect(JSON.stringify(fake.doGenerateCalls[0]?.prompt)).toContain('"type":"file"');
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
