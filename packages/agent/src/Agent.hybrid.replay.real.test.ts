import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteGraphStore } from "@desirepath/memory";
import type { Transition } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import { DEFAULT_MODEL_PATH, MODEL_ENV } from "@desirepath/vision";
import { type Harness, startHarness } from "./testing/harness.js";
import { throwingDeps } from "./testing/throwingDeps.js";
import type { FixtureServer } from "./testing/testServer.js";
import { Agent } from "./Agent.js";
import {
  allowPayOnly,
  CHECKOUT_SCRIPT,
  checkoutDeps,
  openCheckout,
  paid,
  startFrameServer,
} from "./testing/mixedCheckout.js";
import { hasRealOcr, realOcr } from "./testing/ocrCheckout.js";
import { VisionSession } from "./vision/index.js";

const modelPath = process.env[MODEL_ENV] ?? DEFAULT_MODEL_PATH;
const config = { variables: { name: "Ada Lovelace", email: "ada@example.com" } };
const GOAL = "fill in name and email and pay";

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

/** Where run 1 went: one printable line per learned edge. */
function describeEdges(transitions: readonly Transition[]): string {
  return transitions
    .map((t) => {
      const target = "target" in t.action ? t.action.target.locator : "";
      return `${t.action.kind} ${target} (${t.decidedBy}) ${t.from.hash === t.to.hash ? "self-loop" : "-> new state"}`;
    })
    .join("\n  ");
}

// Run 1 learns on a page whose notice shifts the frame down, so the pay box is learned at a position
// and crop the clean page of run 2 does not have. A moved visual
// control is only recognized by the text OCR reads in it (docs/decisions/009): with OCR run 2 finds
// "Pay now" again (exactly the same text, and `confirm` is still asked) and needs 0 model calls;
// without OCR the replayer hands off and the model looks at the live page again.
describe.skipIf(!existsSync(modelPath))("hybrid replay with the real UI-DETR", () => {
  it.each([
    ["cross-origin", hasRealOcr, hasRealOcr ? 0 : 1],
    ["same-origin", hasRealOcr, hasRealOcr ? 0 : 1],
    ["cross-origin", false, 1],
    ["same-origin", false, 1],
  ] as const)(
    "run 2 on a %s frame that has moved, OCR %s: %i model calls",
    async (kind, ocr, modelCalls) => {
      const element = "pay button";
      const reader = ocr && hasRealOcr ? async () => realOcr : undefined;
      const session = () => new VisionSession({ reader });
      const store = new SqliteGraphStore(":memory:");
      const open = async () => {
        const page = await h.newPage();
        if (kind === "same-origin") await page.goto(`${h.server.baseUrl}/mixed-checkout.html`);
        else await openCheckout(page, h.server.baseUrl, frames);
        await page.frameLocator("#pay-frame").locator("#host").waitFor({ state: "attached" });
        return page;
      };
      const learn = checkoutDeps(undefined as never, CHECKOUT_SCRIPT, session(), element);
      const shifted = await open();
      await shifted.evaluate(
        `Object.assign(document.getElementById("notice"), { hidden: false, className: "shipping" })`,
      );
      const first = await new Agent(shifted, config, {
        ...learn.deps,
        store,
        isDone: paid,
        confirm: allowPayOnly,
      }).run(GOAL);
      expect(first.success).toBe(true);

      const log: string[] = [];
      const logger: Logger = { warn: (m, c) => void log.push(`${m} ${JSON.stringify(c ?? {})}`) };
      const fake = throwingDeps();
      const cascade = checkoutDeps(undefined as never, [], session(), element);
      const second = await new Agent(await open(), config, {
        ...(modelCalls === 0 ? { ...fake, vision: session() } : cascade.deps),
        store,
        isDone: paid,
        confirm: allowPayOnly,
        logger,
      }).run(GOAL);
      const route = second.transitions.map((t) => `${t.action.kind}:${t.decidedBy}`).join(" ");
      process.stdout.write(
        `[${kind}] run 1 learned\n  ${describeEdges(first.transitions)}\n[${kind}] run 2 ${route} | steps=${second.steps} ${second.reason} | warnings=${log.length}\n`,
      );
      expect(second.success).toBe(true);
      expect(second.llmCalls).toBe(modelCalls);
      expect(fake.calls()).toBe(0);
      if (modelCalls === 0) {
        expect(second.reason).toBe("goal reached (replay)");
        // The only warning is the gate asking `confirm` again for the pay click (it is read as "Pay now").
        expect(log).toHaveLength(1);
        expect(log[0]).toContain("irreversible replay click");
        expect(log[0]).toContain("confirmed");
      } else {
        expect(cascade.vision.doGenerateCalls).toHaveLength(1);
      }
      store.close();
    },
    60_000,
  );
});
