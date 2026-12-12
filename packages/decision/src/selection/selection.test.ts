import { describe, expect, it } from "vitest";
import type { Candidate, HistoryEntry } from "@desirepath/core";
import { LlmDecisionModel } from "../llm/LlmDecisionModel.js";
import { createFakeLanguageModel } from "../testing/FakeLanguageModel.js";
import { candidate, request } from "../testing/fixtures.js";
import { selectCandidates } from "./selectCandidates.js";

const links = (n: number): Candidate[] =>
  Array.from({ length: n }, (_, i) => candidate(`c${i}`, "link", `Page number ${i}`, ["click"]));
const below = (c: Candidate): Candidate => ({ ...c, status: { offscreen: true } });

describe("selectCandidates", () => {
  it("shows everything when it fits", () => {
    const all = links(10);
    expect(selectCandidates({ goal: "x", candidates: all, limit: 10 })).toEqual({
      shown: all,
      omitted: 0,
    });
  });

  it("keeps the goal-relevant element out of the cut, in DOM order, and counts the rest", () => {
    const all = links(300).map(below);
    all[250] = below(candidate("c250", "link", "Form Authentication", ["click"]));
    const { shown, omitted } = selectCandidates({
      goal: "open the form authentication page",
      candidates: all,
      limit: 100,
    });
    expect(shown).toHaveLength(100);
    expect(omitted).toBe(200);
    expect(shown.map((c) => c.id)).toContain("c250");
    const indexes = shown.map((c) => Number(c.id.slice(1)));
    expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
  });

  it("weights rare words over words most elements share", () => {
    const all = links(200).map((c, i) => ({ ...c, name: `Locator method ${i}` }));
    all[150] = candidate("c150", "link", "textContent", ["click"]);
    const { shown } = selectCandidates({
      goal: "locator method that returns the text content",
      candidates: all,
      limit: 20,
    });
    expect(shown.map((c) => c.id)).toContain("c150");
  });

  it("uses the steps done so far", () => {
    const all = links(200);
    all[180] = candidate("c180", "textbox", "Zipcode", ["fill"]);
    const history: HistoryEntry[] = [
      {
        kind: "fill",
        role: "textbox",
        name: "Street",
        placeholder: "%zipcode%",
        outcome: "state changed",
      },
    ];
    const { shown } = selectCandidates({ goal: "check out", history, candidates: all, limit: 20 });
    expect(shown.map((c) => c.id)).toContain("c180");
  });

  it("keeps a share for form controls, landmarks and the viewport without any word match", () => {
    const all = links(300).map(below);
    all[290] = below(candidate("c290", "textbox", "Query", ["fill"]));
    all[270] = below({
      ...candidate("c270", "link", "Products", ["click"]),
      landmark: "navigation",
    });
    all[299] = candidate("c299", "link", "Visible one", ["click"]);
    const { shown } = selectCandidates({ goal: "zzz", candidates: all, limit: 60 });
    const ids = shown.map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(["c290", "c270", "c299"]));
  });

  it("joins neighbouring words (log in finds Login) and ignores stop words", () => {
    const all = links(200);
    all[120] = candidate("c120", "link", "Login", ["click"]);
    all[121] = candidate("c121", "link", "The page", ["click"]);
    const { shown } = selectCandidates({ goal: "log in to the page", candidates: all, limit: 10 });
    expect(shown.map((c) => c.id)).toContain("c120");
  });
});

describe("LlmDecisionModel with a long list", () => {
  it("shows the selection and tells the model how many elements were left out", async () => {
    let seen = "";
    const fake = createFakeLanguageModel((text) => {
      seen = text;
      return { candidateId: "c250", confidence: 0.9, reason: "r" };
    });
    const all = links(300);
    all[250] = candidate("c250", "link", "Form Authentication", ["click"]);
    const result = await new LlmDecisionModel({ model: fake, maxCandidates: 100 }).decide(
      request(all, "open the form authentication page"),
      new AbortController().signal,
    );
    expect(result).toMatchObject({ kind: "choice", candidateId: "c250" });
    expect(seen).toContain("200 more interactive elements on the page are not listed");
    expect(seen.match(/^- c\d+ \|/gm)).toHaveLength(100);
    expect(seen).toContain('"Form Authentication"');
  });

  it("says nothing about omissions when everything is listed", async () => {
    let seen = "";
    const fake = createFakeLanguageModel((text) => {
      seen = text;
      return { candidateId: "c0", confidence: 0.9, reason: "r" };
    });
    await new LlmDecisionModel({ model: fake }).decide(
      request(links(5)),
      new AbortController().signal,
    );
    expect(seen).not.toContain("not listed");
  });
});
