import { describe, expect, it } from "vitest";
import type { Candidate } from "@desirepath/core";
import { avoidKey, blockKey, statusSignature } from "./candidateKeys.js";
import { pressOffer } from "./pressCandidates.js";
import type { Observation } from "./StateObserver.js";

const field = (status?: Candidate["status"]): Candidate => ({
  id: "c0",
  role: "textbox",
  name: "Todo",
  actions: ["fill"],
  box: { x: 0, y: 0, w: 1, h: 1 },
  source: "dom",
  locator: 'role=textbox[name="Todo"s]',
  status,
});
const obs = (...candidates: Candidate[]): Observation => ({
  candidates,
  state: { version: 2, origin: "http://x", hash: "h" },
  url: "http://x/",
});

describe("scroll position is no state", () => {
  it("does not change the field-state signature or the block key", () => {
    const top = obs(field({ filled: true }));
    const scrolled = obs(field({ filled: true, offscreen: true }));
    expect(statusSignature(scrolled)).toBe(statusSignature(top));
    expect(blockKey(scrolled, field())).toBe(blockKey(top, field()));
  });

  it("still sees a field that was filled", () => {
    expect(statusSignature(obs(field({ filled: true })))).not.toBe(
      statusSignature(obs(field({ filled: false }))),
    );
  });
});

describe("Enter step of a field", () => {
  it("has its own block and avoid keys, and the field's locator", () => {
    const enter = pressOffer(field({ filled: true }));
    expect(enter).toMatchObject({ id: "c0:enter", actions: ["press"], locator: field().locator });
    const o = obs(field({ filled: true }));
    expect(blockKey(o, enter as Candidate)).not.toBe(blockKey(o, field()));
    expect(avoidKey(o.state, field().locator, true)).not.toBe(avoidKey(o.state, field().locator));
  });

  it("is only offered for a filled DOM text field", () => {
    expect(pressOffer(field({ filled: false }))).toBeUndefined();
    expect(
      pressOffer({ ...field({ filled: true }), role: "combobox", actions: ["select"] }),
    ).toBeUndefined();
    expect(pressOffer({ ...field({ filled: true }), source: "vision" })).toBeUndefined();
  });
});
