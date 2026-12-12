import { toGoal, type Candidate } from "@desirepath/core";
import { describe, expect, it } from "vitest";
import { candidate } from "../../testing/fixtures.js";
import { JevClient } from "./JevClient.js";
import { JevRanker } from "./JevRanker.js";

const key = process.env["TYPESAFE_API_KEY"];
const live = Boolean(key) && process.env["DESIREPATH_LIVE"] === "1";

const login: Candidate[] = [
  candidate("e1", "textbox", "Email", ["fill"]),
  candidate("e2", "textbox", "Password", ["fill"]),
  candidate("e3", "button", "Sign in", ["click"]),
  candidate("e4", "link", "Forgot password?", ["click"]),
  candidate("e5", "link", "Pricing", ["click"]),
];
const cart: Candidate[] = [
  candidate("p1", "button", "Add to cart", ["click"]),
  candidate("p2", "link", "Reviews (120)", ["click"]),
  candidate("p3", "button", "Checkout", ["click"]),
  candidate("p4", "link", "Home", ["click"]),
];
const goalFallback = "sign in";
const cases: [string, Candidate[]][] = [
  ["sign in to the shop", login],
  ["click the button that signs the user in", login],
  ["add the product to the cart", cart],
  ["go to checkout", cart],
  ["open the pricing page", login],
];

const out = (line: string) => process.stdout.write(`${line}\n`);

describe.skipIf(!live)("JevRanker (live)", () => {
  it("ranks login/cart candidates and reports latency", async () => {
    const ranker = new JevRanker({
      client: new JevClient({ apiKey: key ?? "", timeoutMs: 10_000 }),
    });
    const latencies: number[] = [];
    for (let i = 0; i < 10; i++) {
      const [goal, cands] = cases[i % cases.length] ?? [goalFallback, login];
      const t = performance.now();
      const scores = await ranker.score({ goal: toGoal(goal), candidates: cands });
      latencies.push(performance.now() - t);
      const best = [...scores].sort((a, b) => b[1] - a[1])[0];
      out(`"${goal}" -> ${best?.[0]} (${best?.[1].toFixed(3)})`);
      expect(scores.size).toBe(cands.length);
    }
    latencies.sort((a, b) => a - b);
    const q = (p: number) =>
      latencies[Math.min(latencies.length - 1, Math.floor(p * latencies.length))]?.toFixed(0);
    out(`jev latency ms: p50=${q(0.5)} p95=${q(0.95)} (n=${latencies.length})`);
  }, 120_000);
});
