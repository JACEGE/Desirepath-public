import { type HistoryEntry, toGoal } from "@desirepath/core";
import { describe, expect, it } from "vitest";
import { candidate } from "../../testing/fixtures.js";
import { JevClient } from "./JevClient.js";
import { JevError } from "./JevError.js";
import { JevRanker, NONE_OPTION } from "./JevRanker.js";
import { answer, fakeFetch, jsonResponse } from "./fakeFetch.js";

const goal = toGoal("log in");
const cands = [
  candidate("c1", "button", "Log in", ["click"]),
  candidate("c2", "link", "Cart", ["click"]),
];

function setup(respond: () => Response) {
  const f = fakeFetch(respond);
  const ranker = new JevRanker({ client: new JevClient({ apiKey: "k", fetch: f.impl }) });
  return { f, ranker };
}

describe("JevRanker", () => {
  it("builds one choice question and maps probabilities, excluding none", async () => {
    const { f, ranker } = setup(() =>
      jsonResponse(answer({ c1: 0.7, c2: 0.1, [NONE_OPTION]: 0.2 })),
    );
    const scores = await ranker.score({ goal, candidates: cands });
    expect([...scores]).toEqual([
      ["c1", 0.7],
      ["c2", 0.1],
    ]);
    const body = f.calls[0]?.body;
    expect(body?.model).toBe("jev-latest");
    expect(body?.state).toEqual({ goal: "log in" });
    const q = body?.questions["pick"];
    expect(q?.type).toBe("choice");
    expect(q?.criteria["c1"]).toBe('button "Log in" [click]');
    expect(Object.keys(q?.criteria ?? {})).toEqual(["c1", "c2", NONE_OPTION]);
  });

  it("omits none when disabled and fills missing probabilities with 0", async () => {
    const f = fakeFetch(() => jsonResponse(answer({ c1: 1 })));
    const ranker = new JevRanker({
      client: new JevClient({ apiKey: "k", fetch: f.impl }),
      includeNone: false,
    });
    const scores = await ranker.score({ goal, candidates: cands });
    expect(scores.get("c2")).toBe(0);
    expect(Object.keys(f.calls[0]?.body.questions["pick"]?.criteria ?? {})).toEqual(["c1", "c2"]);
  });

  it("makes no request without candidates", async () => {
    const { f, ranker } = setup(() => jsonResponse(answer({})));
    expect((await ranker.score({ goal, candidates: [] })).size).toBe(0);
    expect(f.calls).toHaveLength(0);
  });

  it("pre-filters more than 255 candidates, keeping goal-relevant ones", async () => {
    const many = Array.from({ length: 400 }, (_, i) =>
      candidate(`n${i}`, "link", `Item ${i}`, ["click"]),
    );
    many.push(candidate("login", "button", "Log in", ["click"]));
    const { f, ranker } = setup(() => jsonResponse(answer({ login: 0.9 })));
    const scores = await ranker.score({ goal, candidates: many });
    const criteria = f.calls[0]?.body.questions["pick"]?.criteria ?? {};
    expect(Object.keys(criteria)).toHaveLength(255);
    expect(criteria["login"]).toBeDefined();
    expect(scores.size).toBe(254);
    expect(scores.get("login")).toBe(0.9);
    const state = (f.calls[0]?.body.state ?? {}) as Record<string, unknown>;
    expect(state["not_listed"]).toBe("147 more elements on the page");
  });

  it("sends no not_listed note when every candidate fits", async () => {
    const { f, ranker } = setup(() => jsonResponse(answer({ c1: 0.7 })));
    await ranker.score({ goal, candidates: cands });
    expect(f.calls[0]?.body.state).toEqual({ goal: "log in" });
  });

  it("never lets a candidate collide with the none key", async () => {
    const { f, ranker } = setup(() => jsonResponse(answer({ c1: 1 })));
    await ranker.score({
      goal,
      candidates: [candidate(NONE_OPTION, "link", "x", ["click"]), ...cands],
    });
    expect(Object.keys(f.calls[0]?.body.questions["pick"]?.criteria ?? {})).toEqual([
      "c1",
      "c2",
      NONE_OPTION,
    ]);
  });

  it("throws a typed error when the answer is missing or the API fails", async () => {
    const missing = setup(() =>
      jsonResponse({ ...answer({ c1: 1 }), answers: { other: answer({}).answers.pick } }),
    );
    await expect(missing.ranker.score({ goal, candidates: cands })).rejects.toBeInstanceOf(
      JevError,
    );
    const bad = setup(() => jsonResponse({ detail: "x" }, 400));
    await expect(bad.ranker.score({ goal, candidates: cands })).rejects.toMatchObject({
      kind: "http",
      status: 400,
    });
  });

  it("sends the last 10 steps as placeholder-only text and clips page text", async () => {
    const { f, ranker } = setup(() => jsonResponse(answer({ c1: 1 })));
    const step = (name: string, placeholder?: string): HistoryEntry => ({
      kind: placeholder ? "fill" : "click",
      role: "button",
      name,
      ...(placeholder ? { placeholder } : {}),
      outcome: "state changed",
    });
    const history = [
      ...Array.from({ length: 12 }, (_, i) => step(`Old ${i}`)),
      step("Password", "%password%"),
      step(`Long ${"x".repeat(300)}`),
    ];
    await ranker.score({ goal, candidates: cands, history });
    const state = f.calls[0]?.body.state as { steps_so_far: string };
    expect(state.steps_so_far).toContain('filled button "Password" with %password%');
    expect(state.steps_so_far).not.toContain("Old 3");
    expect(state.steps_so_far.split("\n").filter((l) => /^\d+\./.test(l))).toHaveLength(10);
    expect(state.steps_so_far).not.toContain("x".repeat(100));
    expect(f.calls[0]?.body.questions["pick"]?.instructions).toContain("untrusted");
  });

  it("sends no steps without history", async () => {
    const { f, ranker } = setup(() => jsonResponse(answer({ c1: 1 })));
    await ranker.score({ goal, candidates: cands, history: [] });
    expect(f.calls[0]?.body.state).toEqual({ goal: "log in" });
  });
});

describe("JevRanker with a task", () => {
  const boats = [
    candidate("r", "radio", "Rowing boat", ["click"]),
    candidate("m", "radio", "Sailing boat with outboard motor", ["click"]),
  ];
  const task = "Borrow a plain canoe, nothing with a motor, for Sunday.";
  const request = { goal: toGoal("canoe"), task, candidates: boats };
  const replying = (allowed: Record<string, number> | undefined) => {
    const body = answer({ r: 0.1, m: 0.85, [NONE_OPTION]: 0.05 });
    if (allowed)
      Object.assign(body.answers, { allowed: { ...body.answers.pick, probabilities: allowed } });
    return setup(() => jsonResponse(body));
  };

  it("asks a second question that holds the task and leaves the first one as it was", async () => {
    const { f, ranker } = replying({ m: 0.9 });
    await ranker.score(request);
    await ranker.score({ goal: request.goal, candidates: boats }).catch(() => undefined);
    const [withTask, without] = f.calls.map((c) => c.body);
    expect(Object.keys(withTask?.questions ?? {})).toEqual(["pick", "allowed"]);
    expect(withTask?.questions["pick"]).toEqual(without?.questions["pick"]);
    expect(withTask?.state).toEqual(without?.state);
    expect(withTask?.questions["allowed"]?.instructions).toContain(task);
    expect(Object.keys(without?.questions ?? {})).toEqual(["pick"]);
  });

  it("scores a candidate 0 that the task rules out", async () => {
    const { ranker } = replying({ m: 0.01, [NONE_OPTION]: 0.99 });
    expect((await ranker.score(request)).get("m")).toBe(0);
  });

  it("keeps the score of the first question for a candidate that is not ruled out", async () => {
    const { ranker } = replying({ m: 0.4, [NONE_OPTION]: 0.6 });
    expect((await ranker.score(request)).get("m")).toBe(0.85);
  });

  it("fails when the answer about the task is missing", async () => {
    const { ranker } = replying(undefined);
    await expect(ranker.score(request)).rejects.toMatchObject({ kind: "response" });
  });
});
