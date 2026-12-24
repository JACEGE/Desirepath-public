import { describe, expect, it } from "vitest";
import type { Page } from "playwright";
import type { PartChecker, PartFinding, Transition } from "@desirepath/core";
import { silentLogger } from "@desirepath/decision";
import type { Observation } from "../StateObserver.js";
import { replayProof } from "./replayProof.js";

const signal = new AbortController().signal;
const TASK = "Give the ticket to Kim and close it";

const shown = (hash: string, text: string): Observation => ({
  url: "http://t.test/",
  state: { version: 2, origin: "http://t.test", hash },
  candidates: [],
  page: { url: "http://t.test/", title: "Desk", text, digest: text },
});
const START = shown("a", "Ticket 4");
const END = shown("b", "Ticket 4 Closed");

const step: Transition = {
  from: START.state,
  to: END.state,
  goal: "g",
  action: { kind: "click", target: { role: "button", name: "Close", locator: "x" } },
  sideEffect: false,
  requires: false,
  cost: { medianDurationMs: 5, successRate: 1 },
  stats: { hits: 1, failures: 0, lastSeen: "2026-12-11T00:00:00.000Z" },
  decidedBy: "graph",
};

/** Every part is as likely shown as `likely` says, in order. */
function checkerOf(...likely: number[]): PartChecker & { calls: () => number } {
  let calls = 0;
  const finding = (part: string, i: number): PartFinding => {
    const p = likely[i] ?? 0;
    return { part, shown: p, contradicted: 0, missing: 1 - p, idle: 0, best: undefined };
  };
  return {
    calls: () => calls,
    check: async ({ parts }) => {
      calls += 1;
      return parts.map(({ text }, i) => finding(text, i));
    },
  };
}

type Case = {
  now?: Observation;
  evidence?: string[];
  pixels?: boolean;
  checker?: PartChecker;
  isDone?: boolean;
};

const verdict = ({ now = END, evidence = [], pixels = false, checker, isDone }: Case) =>
  replayProof({
    page: {} as Page,
    isDone: isDone === undefined ? undefined : async () => isDone,
    config: { variables: {} },
    task: TASK,
    pages: { atStart: START },
    checker,
    logger: silentLogger,
  })({ observation: now, evidence, steps: [step], pixels, look: async () => now }, signal);

describe("the proof of a replayed goal", () => {
  it("is the stored words of the page, without asking anybody", async () => {
    const checker = checkerOf(0, 0);
    expect(await verdict({ evidence: ["Closed"], checker })).toBe("proved");
    expect(await verdict({ evidence: ["Assigned"], checker })).toBe("unproved");
    expect(checker.calls()).toBe(0);
  });

  it("is a check of every part when no words were stored", async () => {
    expect(await verdict({ checker: checkerOf(0.9, 0.8) })).toBe("proved");
    expect(await verdict({ checker: checkerOf(0.9, 0.1) })).toBe("unproved");
  });

  it("is not an unclear answer", async () => {
    expect(await verdict({ checker: checkerOf(0.9, 0.5) })).toBe("unproved");
  });

  it("is not the stored words alone when pixels had a part in it", async () => {
    const evidence = ["Closed"];
    expect(await verdict({ evidence, pixels: true, checker: checkerOf(0.9, 0.1) })).toBe(
      "unproved",
    );
    expect(await verdict({ evidence, pixels: true })).toBe("unproved");
    expect(await verdict({ evidence, pixels: true, checker: checkerOf(0.9, 0.9) })).toBe("proved");
  });

  it("is something new on the page when there is no checker", async () => {
    expect(await verdict({})).toBe("proved");
    expect(await verdict({ now: START })).toBe("unproved");
  });

  it("is the caller's own check where there is one", async () => {
    const checker = checkerOf(0, 0);
    expect(await verdict({ isDone: true, pixels: true, checker })).toBe("proved");
    expect(await verdict({ isDone: false, checker })).toBe("unproved");
    expect(checker.calls()).toBe(0);
  });

  it("stays open when the check fails", async () => {
    const checker: PartChecker = { check: async () => Promise.reject(new Error("down")) };
    expect(await verdict({ checker })).toBe("unchecked");
  });
});
