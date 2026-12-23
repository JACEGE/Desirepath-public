import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { silentLogger } from "@desirepath/decision";
import { Executor } from "./Executor.js";
import { StepActor } from "./StepActor.js";
import { type Harness, startHarness } from "./testing/harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const signal = new AbortController().signal;
const CHUNK = `document.querySelector("main").innerHTML = "<h1>Documentation</h1>";`;

async function open(path: string, chunkDelayMs = 0): Promise<Page> {
  const page = await h.newPage();
  await page.route("**/docs-chunk.js", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, chunkDelayMs));
    await route.fulfill({ contentType: "text/javascript", body: CHUNK });
  });
  await page.goto(`${h.server.baseUrl}/${path}`);
  return page;
}

async function click(page: Page, locator: string): Promise<number> {
  const actor = new StepActor({
    page,
    executor: new Executor(page),
    timeouts: { actionMs: 5000, settleMs: 5000 },
    logger: silentLogger,
  });
  const outcome = await actor.act({ exec: { kind: "click", locator }, role: "link" }, signal);
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.durationMs;
}
const heading = (page: Page): Promise<string> => page.locator("h1").innerText();

describe("settling after a client-side navigation", () => {
  it("waits for the content of a route whose code is still loading", async () => {
    const page = await open("lazy-route.html", 400);
    await click(page, "#docs");
    expect(await heading(page)).toBe("Documentation");
  });

  it("gives up on a load that does not end in time", async () => {
    const page = await open("lazy-route.html", 4000);
    expect(await click(page, "#docs")).toBeLessThan(2500);
    expect(await heading(page)).toBe("Home");
  });

  it("does not slow down clicks that load nothing, also on a polling page", async () => {
    for (const path of ["lazy-route.html", "lazy-route.html?poll=1"]) {
      const page = await open(path);
      expect(await click(page, "button")).toBeLessThan(400);
      expect(await click(page, "a[href='#anchor']")).toBeLessThan(500);
    }
  });
});
