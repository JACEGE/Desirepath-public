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

  it("keeps the card text of one of several equal controls", () => {
    const h = new RunHistory();
    const more = { ...cand("More", {}), context: "Rent tables" };
    h.fail({ kind: "click", candidate: more });
    expect(h.recent()).toMatchObject([{ name: "More", context: "Rent tables" }]);
  });

  it("stalls after consecutive steps without effect and recovers on progress", () => {
    const h = new RunHistory();
    const c = cand("A", { filled: true });
    const same = obs("h", c);
    // The first fill replaces what the field held, which no flag shows; repeating it does nothing.
    expect(h.record({ from: same, to: same, candidate: c, resolved: fillAction(c) })).toBe(true);
    for (let i = 0; i < MAX_STALLED_STEPS; i++) {
      expect(h.isStalled).toBe(false);
      expect(h.record({ from: same, to: same, candidate: c, resolved: fillAction(c) })).toBe(false);
    }
    expect(h.isStalled).toBe(true);
    expect(
      h
        .recent()
        .slice(1)
        .every((e) => e.outcome === "no visible change"),
    ).toBe(true);
    h.record({ from: same, to: obs("other", c), candidate: c, resolved: fillAction(c) });
    expect(h.isStalled).toBe(false);
  });

  it("keeps only the last 20 steps", () => {
    const h = new RunHistory();
    const c = cand("A");
    for (let i = 0; i < 25; i++) {
      h.record({ from: obs("a", c), to: obs(`b${i}`, c), candidate: c, resolved: fillAction(c) });
    }
    expect(h.recent()).toHaveLength(20);
  });

  it("keeps the model's label of a vision target, shown with its position", () => {
    const h = new RunHistory();
    const c = { ...cand("region abcdefgh"), source: "vision" as const, locator: "xy=44,44" };
    const click = {
      ...fillAction(c),
      action: { kind: "click", target: { role: c.role, name: c.name, locator: c.locator } },
    } as ResolvedAction;
    h.record({
      from: obs("a", c),
      to: obs("b", c),
      candidate: c,
      resolved: click,
      label: "red swatch",
    });
    expect(h.recent()[0]).toMatchObject({ at: "x=44,y=44", label: "red swatch", name: "" });
  });

  it("counts a pixel-only change (vision frame signature) as progress, equal frames as none", () => {
    const h = new RunHistory();
    const c = cand("region abcdefgh");
    const click = {
      ...fillAction(c),
      action: { kind: "click", target: { role: c.role, name: c.name, locator: c.locator } },
    } as ResolvedAction;
    const at = (frame: string): Observation => ({ ...obs("h", c), frame });
    expect(h.record({ from: at("a"), to: at("b"), candidate: c, resolved: click })).toBe(true);
    expect(h.record({ from: at("b"), to: at("b"), candidate: c, resolved: click })).toBe(false);
    expect(h.record({ from: obs("h", c), to: at("b"), candidate: c, resolved: click })).toBe(false);
  });
});
