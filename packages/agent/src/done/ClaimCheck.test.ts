import type { DoneProof, HistoryEntry, PartChecker, PartFinding } from "@desirepath/core";
import { describe, expect, it } from "vitest";
import type { Observation } from "../StateObserver.js";
import { choose, click } from "../testing/claims/claimCase.js";
import { Contradictions } from "../steps/Contradictions.js";
import { ClaimCheck } from "./ClaimCheck.js";
import { PageLog } from "./PageLog.js";

const signal = new AbortController().signal;
const observation = (text: string): Observation => ({
  url: "http://x/",
  state: { version: 2, origin: "http://x", hash: text },
  candidates: [],
  page: { url: "http://x/", title: "", text, digest: text },
});
const START = observation("Bikes City bike E-bike");
const END = observation("Reserved City bike at the station");
const STEPS = [click("City bike"), choose("Pick-up", "Station")];

type Odds = Partial<Omit<PartFinding, "part" | "best">>;
/** One entry per part of the task; the likeliest proof is always step 1. */
const found = (...odds: Odds[]): PartChecker => ({
  check: async ({ parts }) =>
    parts.map(({ text }, i) => ({
      part: text,
      shown: 0,
      contradicted: 0,
      missing: 0,
      idle: 0,
      ...odds[i],
      best: { kind: "step", step: 1 },
    })),
});

function claimCheck(task: string, checker?: PartChecker, steps: HistoryEntry[] = STEPS) {
  const pages = new PageLog();
  pages.note(START);
  const check = new ClaimCheck({
    task,
    pages,
    request: ({ page, candidates }, history) => ({
      task,
      page: page ?? { url: "", title: "", text: "", digest: "" },
      candidates,
      variableNames: [],
      history,
    }),
    checker,
    contradictions: new Contradictions(),
    logger: { warn: () => undefined },
  });
  const history = { recent: () => steps, all: () => steps, hasLeft: () => false };
  const claim = (...proof: [part: string, shownBy: string][]) => {
    const named: DoneProof[] = proof.map(([part, shownBy]) => ({ part, shownBy }));
    return check.weigh({ proof: named, judged: END, now: END, history }, signal);
  };
  return { check, claim, pages };
}

const TASK = "Reserve an e-bike, pick it up at the station";

describe("a claim whose parts are checked", () => {
  it("needs no proof from the planner", async () => {
    const { check, claim } = claimCheck(TASK, found({ shown: 0.9 }, { shown: 0.7, idle: 0.2 }));
    expect(check.asks).toEqual({ doubts: [], bareDone: true });
    expect(await claim()).toEqual({ kind: "proved", evidence: [] });
  });

  it("keeps the page's own words for a replay, without those around them", async () => {
    const checker: PartChecker = {
      check: async ({ parts, proofs }) =>
        parts.map(({ text }) => ({
          part: text,
          shown: 1,
          contradicted: 0,
          missing: 0,
          idle: 0,
          best: proofs.find((p) => p.kind === "page"),
        })),
    };
    const { claim } = claimCheck("Reserve the city bike", checker);
    expect(await claim()).toEqual({ kind: "proved", evidence: ["Reserved City bike"] });
  });

  it("is turned down with what contradicts it, however often the planner insists", async () => {
    const { check, claim } = claimCheck(
      TASK,
      found({ shown: 0.1, contradicted: 0.9 }, { shown: 1 }),
    );
    expect(await claim()).toEqual({ kind: "again" });
    expect(check.asks.doubts).toEqual([expect.stringMatching(/e-bike.*City bike/)]);
    expect(check.needsThought).toBe(false);
    expect(await claim(["Reserve an e-bike", "step 1"])).toEqual({ kind: "again" });
    expect(check.needsThought).toBe(true);
    expect(await claim(["Reserve an e-bike", "step 1"])).toMatchObject({ kind: "unproven" });
  });

  it("takes a proof that code can check for a part that was unclear", async () => {
    const unsure = found({ shown: 0.45, contradicted: 0.55 }, { shown: 1 });
    const proved = claimCheck(TASK, unsure);
    await proved.claim();
    expect(await proved.claim(["an e-bike", "step 1"])).toMatchObject({ kind: "proved" });
    const invented = claimCheck(TASK, unsure);
    await invented.claim();
    expect(await invented.claim(["an e-bike", "step 7"])).toEqual({ kind: "again" });
  });

  it("does not stumble over a condition, but does not store what only the planner waves through", async () => {
    const task = "Reserve a city bike. If there is none, take an e-bike";
    const idle = claimCheck(task, found({ shown: 1 }, { idle: 0.8 }, { idle: 0.9 }));
    expect(await idle.claim()).toMatchObject({ kind: "proved" });
    const unsure = claimCheck(
      task,
      found({ shown: 1 }, { shown: 1 }, { idle: 0.65, missing: 0.35 }),
    );
    await unsure.claim();
    expect(await unsure.claim(["take an e-bike", "nothing to do"])).toEqual({ kind: "doubtful" });
  });

  it("does not let the planner's word alone settle a part Jev hardly takes for a remark", async () => {
    const task = "Water the fern and it has been repotted";
    const unsure = found({ shown: 1 }, { shown: 0.3, idle: 0.55, missing: 0.15 });
    const { check, claim } = claimCheck(task, unsure);
    await claim();
    expect(await claim(["it has been repotted", "nothing to do"])).toEqual({ kind: "again" });
    expect(check.asks.doubts).toEqual([expect.stringContaining("nothing shows")]);
  });

  it("does not accuse the run over a part Jev mostly takes as shown", async () => {
    const task = "Hang the blue lantern in the hall";
    const { check, claim } = claimCheck(task, found({ shown: 0.6, contradicted: 0.3 }));
    await claim();
    const asked = check.asks.doubts.join();
    expect(asked).toContain("not certain");
    expect(asked).toContain("City bike");
    expect(asked).not.toContain("something else");
    expect(await claim([task, "step 1"])).toMatchObject({ kind: "proved" });
  });

  it("says that something else was done when that is what Jev leans to", async () => {
    const task = "Hang the blue lantern in the hall";
    const { check, claim } = claimCheck(task, found({ shown: 0.3, contradicted: 0.6 }));
    await claim();
    expect(check.asks.doubts.join()).toContain("something else than");
  });

  it("asks about a wish that is half shown and half taken for a remark", async () => {
    const task = "Kim looks after the lamp and has already started";
    const { check, claim } = claimCheck(
      task,
      found({ shown: 1 }, { shown: 0.45, idle: 0.4, missing: 0.15 }),
    );
    expect(await claim()).toEqual({ kind: "again" });
    expect(check.asks.doubts).toEqual([expect.stringContaining("has already started")]);
  });

  it("still asks for the values of a sort order", async () => {
    const { check, claim } = claimCheck("Sort by price, cheapest first", found({ shown: 1 }));
    expect(await claim()).toEqual({ kind: "again" });
    expect(check.asks.doubts.join()).toContain("first three values");
  });

  it("falls back to the planner's own proofs when the checker fails, and does not hold it against it", async () => {
    const failing: PartChecker = { check: async () => Promise.reject(new Error("down")) };
    const { check, claim } = claimCheck("Reserve the city bike", failing);
    expect(await claim()).toEqual({ kind: "again" });
    expect(check.asks).toEqual({ doubts: [], bareDone: false });
    expect(check.needsThought).toBe(false);
    expect(await claim(["Reserve the city bike", "Reserved City bike"])).toEqual({
      kind: "proved",
      evidence: ["Reserved City bike"],
    });
  });

  it("takes what a page says for the proof of having reached it", async () => {
    const steps = [click("Rules")];
    const reached = { ...END, url: "http://x/rules" };
    const asked = async (now: Observation) => {
      const { check, pages } = claimCheck("Who may ride the bikes?", undefined, steps);
      pages.note(reached);
      const proof = [{ part: "who may ride the bikes", shownBy: "at the station" }];
      const history = { recent: () => steps, all: () => steps, hasLeft: () => false };
      return (await check.weigh({ proof, judged: now, now, history }, signal)).kind;
    };
    expect(await asked(reached)).toBe("proved");
    // Something was changed here since: words from before do not show that it was the right thing.
    expect(
      await asked({ ...observation("Reserved City bike at the station Saved"), url: reached.url }),
    ).toBe("again");
  });

  it("without a checker is thought about at once when it was turned down", async () => {
    const { check, claim } = claimCheck("Reserve the city bike");
    expect(check.asks.bareDone).toBe(false);
    expect(await claim()).toEqual({ kind: "again" });
    expect(check.needsThought).toBe(true);
    expect(await claim()).toMatchObject({ kind: "unproven" });
  });
});
