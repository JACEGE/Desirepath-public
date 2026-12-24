import type { PartCheckRequest } from "@desirepath/core";
import { describe, expect, it } from "vitest";
import { JevClient } from "../ranker/jev/JevClient.js";
import { fakeFetch, jsonResponse } from "../ranker/jev/fakeFetch.js";
import { JevPartChecker } from "./JevPartChecker.js";

const signal = new AbortController().signal;
const REQUEST: PartCheckRequest = {
  task: "Rent a red bike, no helmet",
  parts: [
    { text: "Rent a red bike", before: "", after: ", no helmet" },
    { text: "no helmet", before: "Rent a red bike, ", after: "" },
  ],
  steps: [
    { kind: "click", role: "button", name: "Help", outcome: "failed" },
    { kind: "click", role: "radio", name: "Blue bike", outcome: "state changed" },
  ],
  page: { url: "http://x/", title: "Bikes", text: "Rented Helmet: no", digest: "" },
  candidates: [],
  proofs: [
    { kind: "step", step: 2 },
    { kind: "page", text: "Helmet: no" },
  ],
};

function checker(answers: Record<string, Record<string, number>>) {
  const { impl, calls } = fakeFetch(() =>
    jsonResponse({
      model: "jev-latest",
      answers: Object.fromEntries(
        Object.entries(answers).map(([key, probabilities]) => [
          key,
          { type: "choice", choice: "", confidence: 0.9, probabilities },
        ]),
      ),
      usage: { input_tokens: 1, output_tokens: 1 },
    }),
  );
  const client = new JevClient({ apiKey: "k", fetch: impl });
  return { check: () => new JevPartChecker({ client }).check(REQUEST, signal), calls };
}

describe("JevPartChecker", () => {
  it("asks about every part in one request and says what probably shows or contradicts it", async () => {
    const { check, calls } = checker({
      n1: { n1: 0.1, contradicts: 0.88, none: 0.02 },
      n2: { n1: 0.2, n2: 0.5, nothing: 0.3 },
    });
    expect(await check()).toEqual([
      {
        part: "Rent a red bike",
        shown: 0.1,
        contradicted: 0.88,
        missing: 0.02,
        idle: 0,
        best: REQUEST.proofs[0],
      },
      {
        part: "no helmet",
        shown: 0.7,
        contradicted: 0,
        missing: 0,
        idle: 0.3,
        best: REQUEST.proofs[1],
      },
    ]);
    expect(calls).toHaveLength(1);
    const question = calls[0]?.body.questions["n1"];
    expect(question?.instructions).toContain('"[[Rent a red bike]], no helmet"');
    expect(question?.criteria["n1"]).toContain('radio "Blue bike"');
    expect(question?.criteria["n2"]).toContain("Helmet: no");
    // A step that failed is told, but cannot be chosen.
    expect(JSON.stringify(question?.criteria)).not.toContain("Help");
    expect(JSON.stringify(calls[0]?.body.state)).toContain("Help");
  });

  it("does not pass over a part without an answer", async () => {
    const { check } = checker({ n1: { n1: 1 } });
    await expect(check()).rejects.toThrow("part 1");
  });
});
