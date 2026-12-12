import { describe, expect, it } from "vitest";
import type { StateFingerprint, Transition } from "@desirepath/core";
import { type TargetSearch, irreversibleStep, recoveryTargets } from "./recoveryTargets.js";

const fp = (hash: string): StateFingerprint => ({ version: 1, origin: "http://x", hash });

function step(from: string, to: string, extra: Partial<Transition> = {}): Transition {
  const name = `${from}>${to}`;
  return {
    from: fp(from),
    to: fp(to),
    goal: "g",
    action: { kind: "click", target: { role: "button", name, locator: name } },
    sideEffect: false,
    requires: false,
    cost: { medianDurationMs: 1, successRate: 1 },
    stats: { hits: 1, failures: 0, lastSeen: "2026-12-12T00:00:00.000Z" },
    decidedBy: "llm",
    ...extra,
  };
}

function search(trail: Transition[], over: Partial<TargetSearch> = {}): TargetSearch {
  const current = trail.at(-1)?.to ?? fp("none");
  return {
    trail,
    current,
    deadEnds: new Set(),
    entryUrl: "http://x/start",
    urlOf: () => undefined,
    hasRoute: () => false,
    ...over,
  };
}

const names = (s: TargetSearch) => recoveryTargets(s).targets.map((t) => t.state.hash);

describe("irreversibleStep", () => {
  it("counts a click named or labeled like a purchase, even without a monitored side effect", () => {
    const click = (name: string, label?: string): Transition =>
      step("a", "b", {
        action: { kind: "click", target: { role: "unknown", name, locator: "xy=1,1", label } },
      });
    expect(irreversibleStep(click("region abcdefgh", "Pay now"))).toBe(true);
    expect(irreversibleStep(click("Delete account"))).toBe(true);
    expect(irreversibleStep(click("region abcdefgh", "save icon"))).toBe(false);
  });

  it("counts monitored side effects but not re-doable form input", () => {
    expect(irreversibleStep(step("a", "b"))).toBe(false);
    expect(irreversibleStep(step("a", "b", { sideEffect: true }))).toBe(true);
    const fill = { kind: "fill", target: { role: "textbox", name: "n", locator: "l" } } as const;
    expect(irreversibleStep(step("a", "a", { sideEffect: true, action: fill }))).toBe(false);
    const box = { kind: "click", target: { role: "checkbox", name: "n", locator: "l" } } as const;
    expect(irreversibleStep(step("a", "a", { sideEffect: true, action: box }))).toBe(false);
  });
});

describe("recoveryTargets", () => {
  const trail = [step("a", "b"), step("b", "c"), step("c", "d")];

  it("lists known-good states latest first, always ending with the entry state", () => {
    const urls: Record<string, string> = { b: "http://x/b" };
    const found = recoveryTargets(
      search(trail, { urlOf: (s) => urls[s.hash], hasRoute: (s) => s.hash === "c" }),
    );
    expect(found.targets.map((t) => [t.state.hash, t.url])).toEqual([
      ["c", undefined],
      ["b", "http://x/b"],
      ["a", "http://x/start"],
    ]);
    expect(found.targets.map((t) => t.index)).toEqual([2, 1, 0]);
  });

  it("skips states without a URL or route, the stuck state and earlier dead ends", () => {
    expect(names(search(trail))).toEqual(["a"]);
    const all = { urlOf: (s: StateFingerprint) => `http://x/${s.hash}` };
    expect(names(search(trail, all))).toEqual(["c", "b", "a"]);
    const dead = new Set([`1|http://x|c`]);
    expect(names(search(trail, { ...all, deadEnds: dead }))).toEqual(["b", "a"]);
    const loop = [step("a", "b"), step("b", "b"), step("b", "b")];
    expect(names(search(loop, all))).toEqual(["a"]);
  });

  it("only goes back to states after the last irreversible step", () => {
    const risky = [step("a", "b"), step("b", "c", { sideEffect: true }), step("c", "d")];
    const all = { urlOf: (s: StateFingerprint) => `http://x/${s.hash}` };
    const found = recoveryTargets(search(risky, all));
    expect(found.targets.map((t) => t.state.hash)).toEqual(["c"]);
    expect(found.blockedBy).toBe(risky[1]);
    const stuckAfter = [step("a", "b"), step("b", "c", { sideEffect: true })];
    expect(recoveryTargets(search(stuckAfter, all)).targets).toEqual([]);
  });
});
