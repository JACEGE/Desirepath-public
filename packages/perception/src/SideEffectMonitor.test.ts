import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SideEffectMonitor } from "./SideEffectMonitor.js";
import { startFixtureServer, type FixtureServer } from "./testServer.js";

let server: FixtureServer;
let browser: Browser;
let page: Page;

beforeAll(async () => {
  server = await startFixtureServer();
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser.close();
  await server.close();
});
beforeEach(async () => {
  page = await (await browser.newContext()).newPage();
});

async function monitored(act: () => Promise<void>) {
  const monitor = new SideEffectMonitor();
  await monitor.start(page);
  await act();
  return monitor.stop();
}

describe("SideEffectMonitor", () => {
  it("login submit: cookie + POST + submit", async () => {
    await page.goto(`${server.baseUrl}/login.html`);
    await page.getByRole("textbox", { name: "Email" }).fill("me@example.com");
    await page.getByRole("textbox", { name: "Password" }).fill("hunter2");
    const report = await monitored(async () => {
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.locator("#dashboard-view").waitFor();
    });
    expect(report.cookiesChanged).toBe(true);
    expect(report.nonGetRequests).toEqual([`POST ${server.baseUrl}/api/login`]);
    expect(report.formSubmitted).toBe(true);
    expect(report.storageChanged).toBe(false);
    expect(report.sideEffect).toBe(true);
  });

  it("invalid login submit has no side effects", async () => {
    await page.goto(`${server.baseUrl}/login.html`);
    const report = await monitored(async () => {
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.getByRole("alert").waitFor();
    });
    expect(report.cookiesChanged).toBe(false);
    expect(report.nonGetRequests).toEqual([]);
  });

  it("contact form submit", async () => {
    await page.goto(`${server.baseUrl}/form.html`);
    await page.getByRole("textbox", { name: "Name" }).fill("Ada");
    await page.getByRole("textbox", { name: "Email" }).fill("a@b.c");
    await page.getByRole("textbox", { name: "Message" }).fill("hi");
    const report = await monitored(async () => {
      await page.getByRole("button", { name: "Submit" }).click();
      await page.getByRole("status").getByText("Thanks").waitFor();
    });
    expect(report.formSubmitted).toBe(true);
    expect(report.nonGetRequests).toHaveLength(1);
    expect(report.cookiesChanged).toBe(false);
  });

  it("add to cart: storage only", async () => {
    await page.goto(`${server.baseUrl}/list-filter.html`);
    const report = await monitored(async () => {
      await page.getByRole("button", { name: "Add to cart" }).first().click();
    });
    expect(report).toMatchObject({
      storageChanged: true,
      cookiesChanged: false,
      formSubmitted: false,
      nonGetRequests: [],
      sideEffect: true,
    });
  });

  it("cookie modal accept: storage change", async () => {
    await page.goto(`${server.baseUrl}/login-modal.html`);
    const report = await monitored(() => page.getByRole("button", { name: "Accept all" }).click());
    expect(report.storageChanged).toBe(true);
  });

  it("tab click: no side effect", async () => {
    await page.goto(`${server.baseUrl}/spa-tabs.html`);
    const report = await monitored(() => page.getByRole("tab", { name: "Products" }).click());
    expect(report).toEqual({
      nonGetRequests: [],
      cookiesChanged: false,
      storageChanged: false,
      formSubmitted: false,
      sideEffect: false,
    });
  });
});
