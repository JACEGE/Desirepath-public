import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PartChecker, Planner, StepChecker } from "@desirepath/core";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { nameGrounder, scriptedPlanner } from "./testing/scriptedPlan.js";
import { throwingDeps } from "./testing/throwingDeps.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const TASK = "Send a gift card for a wedding, in gold";
const DELAY = 150;

/** Every model answers after the same time. */
function slowModels() {
  const plans = scriptedPlanner([
    [
      { kind: "select", target: "Design", text: "Wedding (gold)" },
      { kind: "click", target: "Continue" },
    ],
    "done",
  ]);
  const planner: Planner = {
    plan: async (req, signal) => {
      await sleep(DELAY);
      return plans.plan(req, signal);
    },
  };
  const stepChecker: StepChecker = { check: async () => sleep(DELAY, []) };
  const partChecker: PartChecker = {
    check: async ({ parts, proofs: [best] }) => {
      await sleep(DELAY);
      return parts.map((p) => ({
        part: p.text,
        shown: 0.95,
        contradicted: 0,
        missing: 0,
        idle: 0,
        best,
      }));
    },
  };
  return { planner, stepChecker, partChecker };
}

describe("the time log of a run", () => {
  it("tells what a first run and its repeat waited for", async () => {
    const store = new SqliteGraphStore(":memory:");
    const run = async () => {
      const page = await h.newPage();
      await page.goto(`${h.server.baseUrl}/gift-card.html`);
      const deps = { ...throwingDeps(), ...slowModels(), grounder: nameGrounder(), store };
      const { success, metrics } = await new Agent(page, {}, deps).run(TASK);
      expect(success).toBe(true);
      const logged = Object.values(metrics.phaseMs).reduce((sum, ms) => sum + ms, 0);
      expect(logged).toBeGreaterThan(metrics.durationMs * 0.75);
      expect(logged).toBeLessThanOrEqual(metrics.durationMs + 5);
      return metrics.phaseMs;
    };
    const first = await run();
    expect(first.planner).toBeGreaterThanOrEqual(2 * DELAY - 5);
    expect(first.jev).toBeGreaterThanOrEqual(DELAY - 100);
    expect(first.proof).toBeGreaterThanOrEqual(DELAY - 5);
    for (const phase of ["act", "settle", "look"] as const) expect(first[phase]).toBeGreaterThan(0);
    const again = await run();
    expect(again.planner).toBeUndefined();
    expect(again.act).toBeGreaterThan(0);
  }, 30_000);
});
