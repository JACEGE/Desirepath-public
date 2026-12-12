import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import { type Harness, scriptedDeps, startHarness } from "./testing/harness.js";
import { throwingDeps } from "./testing/throwingDeps.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const variables = { email: "me@example.com", password: "hunter2" };
const LOGIN = [
  { role: "textbox", name: "Email" },
  { role: "textbox", name: "Password" },
  { role: "button", name: "Sign in" },
];
const TABS = [
  { role: "tab", name: "Account" },
  { role: "tab", name: "Orders" },
];
const RUNS = 8;

const pct = (xs: number[], p: number): number =>
  [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))] ?? 0;

describe("replay latency (default settle)", () => {
  it("replays fixture routes at and reports p50/p95 (loose bound, load-sensitive)", async () => {
    const steps: number[] = [];
    for (const [page, script, done, goal] of [
      ["login.html", LOGIN, "Log out", "log in"],
      ["spa-tabs.html", TABS, "Track order", "open orders"],
    ] as const) {
      const store = new SqliteGraphStore(":memory:");
      const open = async () => {
        const p = await h.newPage();
        await p.goto(`${h.server.baseUrl}/${page}`);
        return p;
      };
      const learn = new Agent(
        await open(),
        { variables },
        { ...scriptedDeps(script, done), store },
      );
      expect((await learn.run(goal)).success).toBe(true);
      for (let i = 0; i < RUNS; i++) {
        const deps = { ...throwingDeps(), store };
        const result = await new Agent(await open(), { variables }, deps).run(goal);
        expect(result).toMatchObject({ success: true, llmCalls: 0 });
        steps.push(...result.metrics.stepMs);
      }
      store.close();
    }
    process.stdout.write(
      `replay step ms: p50=${pct(steps, 0.5)} p95=${pct(steps, 0.95)} n=${steps.length}\n`,
    );
    expect(pct(steps, 0.5)).toBeLessThan(200);
  }, 60_000);
});
