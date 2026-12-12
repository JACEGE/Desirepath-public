import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Candidate } from "@desirepath/core";
import { DomPerceiver } from "./DomPerceiver.js";
import { startFixtureServer, type FixtureServer } from "./testServer.js";

let server: FixtureServer;
let browser: Browser;
let page: Page;
beforeAll(async () => {
  server = await startFixtureServer();
  browser = await chromium.launch();
  page = await browser.newPage();
});
afterAll(async () => {
  await browser.close();
  await server.close();
});

const perceive = (): Promise<Candidate[]> =>
  new DomPerceiver().perceive(page, new AbortController().signal);
const named = (cands: Candidate[], name: string): Candidate | undefined =>
  cands.find((c) => c.name === name);

describe("candidate status", () => {
  it("reports filled / selection / checked / checked as booleans, never values", async () => {
    await page.goto(`${server.baseUrl}/form.html`);
    const before = await perceive();
    expect(named(before, "Name")?.status).toEqual({ filled: false });
    expect(named(before, "Topic")?.status?.hasSelection).toBe(true);
    expect(named(before, "Subscribe to newsletter")?.status).toEqual({ checked: false });

    await page.getByRole("textbox", { name: "Name" }).fill("Ada Secret");
    await page.getByRole("checkbox").check();
    const after = await perceive();
    expect(named(after, "Name")?.status).toEqual({ filled: true });
    expect(named(after, "Subscribe to newsletter")?.status).toEqual({ checked: true });
    expect(JSON.stringify(after)).not.toContain("Ada Secret");
  });

  it("marks a filled password field without exposing it", async () => {
    await page.goto(`${server.baseUrl}/login.html`);
    await page.getByRole("textbox", { name: "Password" }).fill("hunter2");
    const cands = await perceive();
    expect(named(cands, "Password")?.status).toEqual({ filled: true });
    expect(JSON.stringify(cands)).not.toContain("hunter2");
  });
});
