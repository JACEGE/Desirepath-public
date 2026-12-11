import type { Transition } from "@desirepath/core";
import { describe, expect, it } from "vitest";
import { stateKey } from "../graph/stateKey.js";
import { edge } from "../testing/builders.js";
import { loadTrace } from "../testing/loadTrace.js";
import { eraseLoops, isConnected } from "./eraseLoops.js";

const path = (t: readonly Transition[]) => [t[0]?.from.hash, ...t.map((s) => s.to.hash)].join(">");

describe("eraseLoops (fixtures)", () => {
  it("Home>Products>Home>Account>Orders => Home>Account>Orders", () => {
    expect(path(eraseLoops(loadTrace("spa-detour")))).toBe("home>account>orders");
  });
  it("A>B>(back)>A>C => A>C", () => {
    expect(path(eraseLoops(loadTrace("back-detour")))).toBe("a>c");
  });
  it("keeps the add-to-cart loop (side effect)", () => {
    const trace = loadTrace("cart-side-effect");
    expect(eraseLoops(trace)).toEqual(trace);
  });
  it("handles empty and loop-free traces", () => {
    expect(eraseLoops([])).toEqual([]);
    const t = [edge("a", "b"), edge("b", "c")];
    expect(eraseLoops(t)).toEqual(t);
  });
  it("erases a pure self loop and nested loops", () => {
    expect(path(eraseLoops([edge("a", "a")]))).toBe("");
    const nested = [edge("a", "b"), edge("b", "c"), edge("c", "b"), edge("b", "a"), edge("a", "d")];
    expect(path(eraseLoops(nested))).toBe("a>d");
  });
  it("erases a clean loop after a kept side-effect loop", () => {
    // a>b>a (side effect, kept) > c > a (clean loop from latest a: dropped)
    const t = [
      edge("a", "b"),
      edge("b", "a", { sideEffect: true }),
      edge("a", "c"),
      edge("c", "a"),
      edge("a", "z"),
    ];
    expect(path(eraseLoops(t))).toBe("a>b>a>z");
  });
});

/** Tiny seeded PRNG (mulberry32). */
function rng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomTrace(rand: () => number): Transition[] {
  const nodes = 2 + Math.floor(rand() * 6);
  const len = Math.floor(rand() * 30);
  const steps: Transition[] = [];
  let cur = Math.floor(rand() * nodes);
  for (let i = 0; i < len; i++) {
    const next = Math.floor(rand() * nodes);
    steps.push(
      edge(`s${cur}`, `s${next}`, { sideEffect: rand() < 0.15, action: { kind: "back" } }),
    );
    cur = next;
  }
  return steps.map((s, i) => ({ ...s, goal: `step${i}` })); // goal tags identify steps
}

describe("eraseLoops (properties, 500 seeded random traces)", () => {
  it("holds all invariants", () => {
    const rand = rng(42);
    for (let n = 0; n < 500; n++) {
      const trace = randomTrace(rand);
      const out = eraseLoops(trace);
      // valid path, same endpoints
      expect(isConnected(out)).toBe(true);
      const first = trace[0];
      const last = trace.at(-1);
      if (first && last) {
        const startOut = out[0]?.from ?? first.from;
        expect(stateKey(startOut)).toBe(stateKey(first.from));
        expect(stateKey(out.at(-1)?.to ?? first.from)).toBe(stateKey(last.to));
      }
      // output is an ordered subsequence of the input (steps tagged by goal)
      let idx = -1;
      for (const s of out) {
        const at = trace.findIndex((x) => x.goal === s.goal);
        expect(at).toBeGreaterThan(idx);
        idx = at;
      }
      // no repeated state unless the loop between visits has a side effect
      const seen = new Map<string, number>();
      const states = [out[0]?.from, ...out.map((s) => s.to)];
      states.forEach((st, i) => {
        if (!st) return;
        const k = stateKey(st);
        const prevIdx = seen.get(k);
        if (prevIdx !== undefined) {
          expect(out.slice(prevIdx, i).some((s) => s.sideEffect)).toBe(true);
        }
        seen.set(k, i);
      });
      // side-effect steps are only dropped together with a clean loop; if the input had none, output is loop-free
      if (!trace.some((s) => s.sideEffect)) {
        expect(new Set(states.map((s) => (s ? stateKey(s) : ""))).size).toBe(states.length);
      }
    }
  });

  it("never drops a side-effect step that is part of the final path's loops", () => {
    // A side-effect step cannot be inside any erased clean loop by construction; check directly.
    const rand = rng(7);
    for (let n = 0; n < 300; n++) {
      const trace = randomTrace(rand);
      const out = eraseLoops(trace);
      const dropped = trace.filter((s) => !out.some((o) => o.goal === s.goal));
      // each dropped side-effect step must lie in a dropped loop, i.e. a clean loop cannot contain it:
      // re-running on the output must be a fixed point.
      expect(eraseLoops(out)).toEqual(out);
      for (const d of dropped) expect(d.sideEffect).toBe(false);
    }
  });
});
