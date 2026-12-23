import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { silentLogger } from "@desirepath/decision";
import { blindRegions, DomPerceiver, probeBlindSpots } from "@desirepath/perception";
import { Executor } from "./Executor.js";
import { StateObserver } from "./StateObserver.js";
import { StepActor } from "./StepActor.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { type FixtureServer, startFixtureServer } from "./testing/testServer.js";

let h: Harness;
let other: FixtureServer;
beforeAll(async () => {
  h = await startHarness();
  other = await startFixtureServer();
});
afterAll(async () => {
  await other.close();
  await h.close();
});

const signal = new AbortController().signal;

async function open(path: string) {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/${path}`);
  return page;
}
const observe = (page: Page) => new StateObserver(page, new DomPerceiver()).observe(signal);
const actorFor = (page: Page) =>
  new StepActor({
    page,
    executor: new Executor(page),
    timeouts: { actionMs: 5000, settleMs: 5000 },
    logger: silentLogger,
  });

describe("elements inside frames", () => {
  for (const [label, frameUrl] of [
    ["same origin", () => ""],
    ["another origin", () => `?frame=${other.baseUrl}/nested-frames-outer.html`],
  ] as const) {
    it(`fills and submits a form two frames deep, ${label}`, async () => {
      const page = await open(`nested-frames.html${frameUrl()}`);
      await page.frameLocator("iframe").frameLocator("iframe").locator("#city").waitFor();
      const before = await observe(page);
      expect(before.candidates.map((c) => c.name)).toEqual(["City", "Send"]);
      expect(before.page?.text).toContain("Delivery");
      const [city, send] = before.candidates;
      if (!city || !send) throw new Error("no form");
      const real = await page
        .frameLocator("iframe")
        .frameLocator("iframe")
        .locator("#city")
        .boundingBox();
      expect(city.box.x).toBeCloseTo(real?.x ?? 0, 0);
      expect(city.box.y).toBeCloseTo(real?.y ?? 0, 0);
      const spots = await probeBlindSpots(page);
      expect(spots.map((s) => s.kind)).toEqual(["frame"]);
      expect(blindRegions(spots, before.candidates)).toEqual([]);

      // The locators still work on a freshly loaded page.
      await page.reload();
      const actor = actorFor(page);
      const fill = { kind: "fill", locator: city.locator, value: "Berlin" } as const;
      expect(await actor.act({ exec: fill, role: city.role }, signal)).toMatchObject({ ok: true });
      const click = { kind: "click", locator: send.locator } as const;
      expect(await actor.act({ exec: click, role: send.role }, signal)).toMatchObject({ ok: true });
      const after = await observe(page);
      expect(after.page?.text.startsWith("Sent to Berlin")).toBe(true);
      expect(after.page?.digest).not.toBe(before.page?.digest);
    });
  }

  for (const mode of ["contenteditable", "design"]) {
    it(`types into a ${mode} editor frame and never reports what was typed`, async () => {
      const page = await open(`editor-frame.html?mode=${mode}`);
      await page.frameLocator("#editor").locator("p").waitFor();
      const before = await observe(page);
      expect(before.candidates).toHaveLength(1);
      const [editor] = before.candidates;
      if (!editor) throw new Error("no editor");
      expect(editor).toMatchObject({
        role: "textbox",
        name: "Rich text editor",
        actions: ["fill"],
      });
      const exec = { kind: "fill", locator: editor.locator, value: "private words" } as const;
      expect(await actorFor(page).act({ exec, role: editor.role }, signal)).toMatchObject({
        ok: true,
      });
      expect(await page.frameLocator("#editor").locator("body").innerText()).toBe("private words");
      const after = await observe(page);
      expect(after.candidates[0]?.status?.filled).toBe(true);
      expect(after.page?.text).toBe("An editor in a frame");
    });
  }
});
