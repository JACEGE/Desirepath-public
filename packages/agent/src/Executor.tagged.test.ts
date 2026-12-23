import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { DomPerceiver } from "@desirepath/perception";
import { Executor } from "./Executor.js";
import { type Harness, startHarness } from "./testing/harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const signal = new AbortController().signal;
const limits = { signal, timeoutMs: 5000 };

async function open(): Promise<Page> {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/icon-buttons.html`);
  return page;
}
const perceive = (page: Page) => new DomPerceiver().perceive(page, signal);
const clicked = (page: Page): Promise<unknown> => page.evaluate("window.__clicked");

async function find(page: Page, name: string, nth = 0) {
  const found = (await perceive(page)).filter((c) => c.name === name)[nth];
  if (!found) throw new Error(`no ${name}`);
  return found;
}

describe("Executor finds the element perception saw", () => {
  it("clicks a button whose accessible name starts with a CSS icon", async () => {
    const page = await open();
    const login = await find(page, "Login");
    const step = { kind: "click", locator: login.locator, elementId: login.id } as const;
    expect(await new Executor(page).execute(step, limits)).toMatchObject({ ok: true });
    expect(await clicked(page)).toEqual(["Login"]);
  });

  it("finds it by our own locator after a re-render, without waiting for a timeout", async () => {
    const page = await open();
    const login = await find(page, "Login");
    await page.evaluate("window.rerender()");
    const step = { kind: "click", locator: login.locator, elementId: login.id } as const;
    const result = await new Executor(page).execute(step, limits);
    expect(result).toMatchObject({ ok: true });
    expect(result.durationMs).toBeLessThan(800);
    expect(await clicked(page)).toEqual(["Login"]);
  });

  it("never lets a stale id hit another element, also not a reused node", async () => {
    const page = await open();
    const first = await find(page, "Buy", 0);
    await page.evaluate("window.reuse()");
    const step = { kind: "click", locator: first.locator, elementId: first.id } as const;
    await new Executor(page).execute(step, limits);
    // The node that carried the id now says "Sell"; the button that says "Buy" is clicked.
    expect(await clicked(page)).toEqual(["Buy 2"]);
  });

  it("gives ids that are unique across snapshots and frames", async () => {
    const page = await h.newPage();
    await page.goto(`${h.server.baseUrl}/nested-frames.html`);
    await page.frameLocator("iframe").frameLocator("iframe").locator("#city").waitFor();
    const ids = [...(await perceive(page)), ...(await perceive(page))].map((c) => c.id);
    expect(new Set(ids).size).toBe(4);
  });

  it("gives up quickly when the element is gone", async () => {
    const page = await open();
    const login = await find(page, "Login");
    await page.evaluate("document.body.textContent = ''");
    const step = { kind: "click", locator: login.locator, elementId: login.id } as const;
    const result = await new Executor(page).execute(step, limits);
    expect(result.ok).toBe(false);
    expect(result.durationMs).toBeLessThan(2500);
  });
});
