import { describe, expect, it } from "vitest";
import type { Candidate } from "@desirepath/core";
import type { ResolvedAction } from "./ActionResolver.js";
import { LoopGuard } from "./LoopGuard.js";
import type { Observation } from "./StateObserver.js";

const field = (status: Candidate["status"]): Candidate => ({
  id: "c0",
  role: "textbox",
  name: "Todo",
  actions: ["fill"],
  box: { x: 0, y: 0, w: 1, h: 1 },
  source: "dom",
  locator: 'role=textbox[name="Todo"s]',
  status,
});
const button = (name: string): Candidate => ({
  ...field(undefined),
  id: `b-${name}`,
  role: "button",
  name,
  actions: ["click"],
  locator: `role=button[name="${name}"s]`,
});
const obs = (hash: string, ...candidates: Candidate[]): Observation => ({
  candidates,
  state: { version: 2, origin: "http://x", hash },
  url: "http://x/",
});
const resolved = (kind: "fill" | "press" | "click", c: Candidate): ResolvedAction => ({
  action: { kind, target: { role: c.role, name: c.name, locator: c.locator } },
  exec: { kind, locator: c.locator, value: "x" },
  usedLlm: false,
});

describe("offering a filled field again (D)", () => {
  it("keeps a filled field closed while nothing moved on, even if the state changes", () => {
    const guard = new LoopGuard();
    const before = obs("s0", field({ filled: false }));
    const filled = obs("s1", field({ filled: true }));
    guard.history.record({
      from: before,
      to: filled,
      candidate: field({}),
      resolved: resolved("fill", field({})),
    });
    expect(guard.open(filled).map((c) => c.id)).toEqual(["c0:enter"]);
    // Another field's fill changes the state hash: still no click or Enter since, so no re-fill.
    const later = obs("s2", field({ filled: true }));
    expect(guard.open(later).map((c) => c.id)).toEqual(["c0:enter"]);
  });

  it("re-offers a field that stays filled once Enter ran and the list grew", () => {
    const guard = new LoopGuard();
    const empty = obs("s0", field({ filled: false }));
    const filled = obs("s1", field({ filled: true }));
    guard.history.record({
      from: empty,
      to: filled,
      candidate: field({}),
      resolved: resolved("fill", field({})),
    });
    const grown = obs("s2", field({ filled: true }), button("Toggle x"));
    const press = guard.open(filled)[0] as Candidate;
    expect(press.actions).toEqual(["press"]);
    guard.history.record({
      from: filled,
      to: grown,
      candidate: press,
      resolved: resolved("press", press),
    });
    expect(guard.open(grown).map((c) => c.id)).toEqual(["c0", "b-Toggle x"]);
  });

  it("does not re-offer it after a click that left the state unchanged", () => {
    const guard = new LoopGuard();
    const filled = obs("s1", field({ filled: true }));
    guard.history.record({
      from: obs("s0", field({ filled: false })),
      to: filled,
      candidate: field({}),
      resolved: resolved("fill", field({})),
    });
    const click = button("Help");
    guard.history.record({
      from: filled,
      to: filled,
      candidate: click,
      resolved: resolved("click", click),
    });
    expect(guard.open(obs("s1", field({ filled: true }), click)).map((c) => c.id)).toEqual([
      "b-Help",
    ]);
  });

  it("offers a field that was emptied again", () => {
    const guard = new LoopGuard();
    const filled = obs("s1", field({ filled: true }));
    guard.history.record({
      from: obs("s0", field({ filled: false })),
      to: filled,
      candidate: field({}),
      resolved: resolved("fill", field({})),
    });
    const emptied = obs("s2", field({ filled: false }));
    expect(guard.open(emptied).map((c) => c.id)).toEqual(["c0"]);
  });

  it("offers Enter only for the field typed into last, and not for a select or a vision box", () => {
    const guard = new LoopGuard();
    const empty = obs("s0", field({ filled: false }));
    const filled = obs("s1", field({ filled: true }));
    const select = {
      ...field({ hasSelection: true }),
      id: "s",
      role: "combobox",
      actions: ["select" as const],
      locator: "sel",
    };
    guard.history.record({
      from: empty,
      to: filled,
      candidate: field({}),
      resolved: resolved("fill", field({})),
    });
    expect(guard.open(obs("s1", field({ filled: true }), select)).map((c) => c.id)).toEqual([
      "c0:enter",
      "s",
    ]);
    guard.history.record({
      from: filled,
      to: filled,
      candidate: button("x"),
      resolved: resolved("click", button("x")),
    });
    expect(guard.open(obs("s1", field({ filled: true }))).map((c) => c.id)).toEqual([]);
  });
});
