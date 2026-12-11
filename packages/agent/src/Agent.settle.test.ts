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
const REPEATS = 5;

type Scenario = {
  name: string;
  page: string;
  goal: string;
  script: { role: string; name: string }[];
  done: string;
  steps: number;
};
const scenarios: Scenario[] = [
  {
    name: "login (3 steps, POST + cookie)",
    page: "login.html",
    goal: "log in",
    script: [
      { role: "textbox", name: "Email" },
      { role: "textbox", name: "Password" },
      { role: "button", name: "Sign in" },
    ],
    done: "Log out",
    steps: 3,
  },
  {
    name: "spa-tabs (2 steps)",
    page: "spa-tabs.html",
    goal: "open orders",
    script: [
      { role: "tab", name: "Account" },
      { role: "tab", name: "Orders" },
    ],
    done: "Track order",
    steps: 2,
  },
];

const median = (xs: number[]): number =>
  [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

/** Median per-step latency of a replay with the given DOM-quiet window. */
async function replayLatency(s: Scenario, store: SqliteGraphStore, quietMs: number) {
  const perStep: number[] = [];
  for (let i = 0; i < REPEATS; i++) {
    const page = await (await h.browser.newContext()).newPage();
    await page.goto(`${h.server.baseUrl}/${s.page}`);
    const agent = new Agent(page, { variables, settle: { quietMs } }, { ...throwingDeps(), store });
    const result = await agent.run(s.goal);
    expect(result).toMatchObject({ success: true, steps: s.steps, llmCalls: 0 });
    perStep.push(result.metrics.durationMs / s.steps);
    await page.context().close();
  }
  return Math.round(median(perStep));
}

describe("adaptive settle", () => {
  it.each(scenarios)(
    "replays $name faster than the old fixed 150 ms quiet wait",
    async (s) => {
      const store = new SqliteGraphStore(":memory:");
      const page = await (await h.browser.newContext()).newPage();
      await page.goto(`${h.server.baseUrl}/${s.page}`);
      const learn = new Agent(page, { variables }, { ...scriptedDeps(s.script, s.done), store });
      expect((await learn.run(s.goal)).success).toBe(true);

      const before = await replayLatency(s, store, 150);
      const after = await replayLatency(s, store, 50);
      out(
        `settle latency ${s.name}: before (150ms quiet) ${before} ms/step, after (50ms) ${after} ms/step`,
      );
      expect(after).toBeLessThan(before);
      store.close();
    },
    60_000,
  );
});

function out(line: string): void {
  process.stdout.write(`${line}\n`);
}
