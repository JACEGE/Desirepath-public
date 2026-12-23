import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { VisionPerceiver } from "@desirepath/vision";
import { Agent } from "./Agent.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { checkoutDetector, openCheckout, paid, startFrameServer } from "./testing/mixedCheckout.js";
import { askingConfirm, fakeReader } from "./testing/ocrCheckout.js";
import { type Turn, nameGrounder, scriptedPlanner } from "./testing/scriptedPlan.js";
import type { FixtureServer } from "./testing/testServer.js";
import { throwingDeps } from "./testing/throwingDeps.js";
import { VisionSession } from "./vision/index.js";

let h: Harness;
let frames: FixtureServer;
beforeAll(async () => {
  h = await startHarness();
  frames = await startFrameServer();
});
afterAll(async () => {
  await h.close();
  await frames.close();
});

/** The pay button sits in a closed shadow root: only pixels show it. */
async function run(allowed: boolean, turns: Turn[]) {
  const page = await h.newPage();
  await openCheckout(page, h.server.baseUrl, frames);
  const detector = checkoutDetector(page);
  const vision = new VisionSession({
    load: async () => new VisionPerceiver(detector),
    reader: async () => fakeReader("Pay now"),
  });
  const planner = scriptedPlanner(turns);
  const confirm = askingConfirm(() => allowed);
  const deps = { ...throwingDeps(), planner, grounder: nameGrounder(), vision, confirm };
  const config = { variables: { name: "Ada", email: "ada@example.com" }, dbPath: ":memory:" };
  const result = await new Agent(page, config, deps).run("fill in the name and pay");
  return { result, planner, confirm, paid: await paid(page), deps };
}

const PLAN: Turn = [
  { kind: "fill", target: "Name", variable: "name" },
  { kind: "fill", target: "Email", variable: "email" },
  { kind: "click", target: "Pay now" },
];

describe("planned steps on controls only pixels show", () => {
  it("finds the control by its caption, without a decision model", async () => {
    const { result, planner, confirm, paid: done, deps } = await run(true, [PLAN, "done"]);
    expect(result).toMatchObject({ success: true, steps: 3, llmCalls: 2 });
    expect(done).toBe(true);
    expect(deps.calls()).toBe(0);
    expect(confirm.asked).toHaveLength(1);
    expect(planner.requests[0]?.unlisted).toBe(true);
  }, 30_000);

  it("asks before an irreversible one and stops when denied", async () => {
    const { result, paid: done } = await run(false, [PLAN]);
    expect(result).toMatchObject({ success: false, steps: 2 });
    expect(done).toBe(false);
  }, 30_000);
});
