import { describe, expect, it } from "vitest";
import type { Candidate } from "@desirepath/core";
import type { ResolvedAction } from "./ActionResolver.js";
import { MAX_STALLED_STEPS, RunHistory } from "./RunHistory.js";
import type { Observation } from "./StateObserver.js";

const cand = (name: string, status?: Candidate["status"]): Candidate => ({
  id: name,
  role: "textbox",
  name,
  actions: ["fill"],
  box: { x: 0, y: 0, w: 1, h: 1 },
  source: "dom",
  locator: `loc-${name}`,
  status,
});
const obs = (hash: string, ...candidates: Candidate[]): Observation => ({
  candidates,
  state: { version: 1, origin: "http://x", hash },
  url: "http://x/",
});
const fillAction = (c: Candidate): ResolvedAction => ({
  action: {
    kind: "fill",
    target: { role: c.role, name: c.name, locator: c.locator },
    value: "%user%",
  },
  exec: { kind: "fill", locator: c.locator, value: "secret" },
  usedLlm: false,
});

describe("RunHistory", () => {
  it("counts a fill that flips filled as progress and hides the field afterwards", () => {
    const h = new RunHistory();
    const empty = cand("User", { filled: false });
    const filled = cand("User", { filled: true });
    const from = obs("h", empty);
    const to = obs("h", filled);
    expect(h.record({ from, to, candidate: empty, resolved: fillAction(empty) })).toBe(true);
    expect(h.alreadyDone(to, filled)).toBe(true);
    expect(h.alreadyDone(from, empty)).toBe(false);
    expect(h.recent()).toEqual([
      {
        kind: "fill",
        role: "textbox",
        name: "User",
        placeholder: "%user%",
        outcome: "state changed",
      },
    ]);
    expect(JSON.stringify(h.recent())).not.toContain("secret");
  });

  it("stalls after consecutive steps without effect and recovers on progress", () => {
    const h = new RunHistory();
    const c = cand("A", { filled: true });
    const same = obs("h", c);
    for (let i = 0; i < MAX_STALLED_STEPS; i++) {
      expect(h.isStalled).toBe(false);
      expect(h.record({ from: same, to: same, candidate: c, resolved: fillAction(c) })).toBe(false);
    }
    expect(h.isStalled).toBe(true);
    expect(h.recent().every((e) => e.outcome === "no visible change")).toBe(true);
    h.record({ from: same, to: obs("other", c), candidate: c, resolved: fillAction(c) });
    expect(h.isStalled).toBe(false);
  });

  it("keeps only the last 10 steps", () => {
    const h = new RunHistory();
    const c = cand("A");
    for (let i = 0; i < 15; i++) {
      h.record({ from: obs("a", c), to: obs(`b${i}`, c), candidate: c, resolved: fillAction(c) });
    }
    expect(h.recent()).toHaveLength(10);
  });
});
