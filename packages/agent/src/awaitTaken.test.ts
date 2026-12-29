import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Executor } from "./Executor.js";
import { StartPage } from "./StartPage.js";
import { type Harness, startHarness } from "./testing/harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

async function use(query: string, locator: string, ageMs = 0) {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/late-controls.html?${query}`);
  await sleep(ageMs);
  const start = new StartPage(page);
  await start.remember();
  const limits = { signal: new AbortController().signal, timeoutMs: 5000 };
  const executor = new Executor(page, undefined, start);
  const done = await executor.execute({ kind: "click", locator }, limits);
  expect(done).toMatchObject({ ok: true });
  const { used, left } = await page.evaluate<{ used: string[]; left: boolean }>(
    "({ used: window.__used, left: '__desirepathPressed' in window })",
  );
  expect(left).toBe(false);
  return { used, ms: done.durationMs };
}

describe("what only works once a script takes it over", () => {
  it.each([
    ["a button", "#button", "button"],
    ["a box that looks like one", "#box", "box"],
    ["a link that leads nowhere", "#nowhere", "nowhere"],
    ["a button heard by what is around it", "#inside", "around"],
    ["a web component", "#component", "component"],
  ])("is pressed once, as soon as that is so: %s", async (_, step, name) => {
    const { used, ms } = await use("late=400", step);
    expect(used).toEqual([name]);
    expect(ms).toBeLessThan(800);
  });

  it("is pressed all the same when that does not come", async () => {
    const { used, ms } = await use("", "#button");
    expect(used).toEqual([]);
    expect(ms).toBeGreaterThan(500);
  });
});

describe("what is not held up", () => {
  it.each([
    ["a link with an address", "", "#leaving"],
    ["a link to a place on the page", "", "#anchor"],
    ["a form", "", "#form button"],
    ["a box to tick", "", "#tick"],
    ["the words next to it", "", "#label"],
    ["what the browser opens", "", "summary"],
    ["a button of a page that listens at the document", "heard", "#button"],
    ["a button a framework has marked", "marked", "#button"],
  ])("%s", async (_, query, step) => {
    expect((await use(query, step)).ms).toBeLessThan(450);
  });

  it("a button on a page that has been open for a while", async () => {
    expect((await use("", "#button", 900)).ms).toBeLessThan(450);
  });
});
