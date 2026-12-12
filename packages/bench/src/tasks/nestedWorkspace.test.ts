import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { nestedWorkspace } from "./nestedWorkspace.js";
import { startLocalServers, type LocalServers } from "./localServer.js";

// A human-style solution of the fixture, step by step, with the real checker (offline, local servers).
describe("nested-workspace fixture", () => {
  let browser: Browser;
  let servers: LocalServers;
  beforeAll(async () => {
    browser = await chromium.launch();
    servers = await startLocalServers({ local: 0, frame: 0 });
  });
  afterAll(async () => {
    await browser.close();
    await servers.close();
  });

  async function open(): Promise<Page> {
    const page = await (
      await browser.newContext({ viewport: { width: 1280, height: 720 } })
    ).newPage();
    page.setDefaultTimeout(3000);
    await page.goto(nestedWorkspace.startUrl(servers));
    return page;
  }
  const inner = (page: Page) => page.frameLocator("#outer").frameLocator("#inner");

  async function saveConnection(page: Page, region: string): Promise<void> {
    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("menuitem", { name: "Settings" }).click();
    await page.getByRole("tab", { name: "Integrations" }).click();
    await page.getByRole("button", { name: "Add connection" }).click();
    await page.getByLabel("Connection name").fill("Acme Labs");
    await inner(page).getByRole("radio", { name: region }).click();
    await inner(page).getByRole("switch", { name: "Enable sync" }).click();
    await inner(page).getByRole("button", { name: "Save connection" }).click();
  }

  async function boxOf(page: Page, selector: string) {
    const box = await page.locator(selector).boundingBox();
    if (!box) throw new Error(`${selector} has no box`);
    return box;
  }

  async function finish(page: Page): Promise<void> {
    await page.getByRole("button", { name: "Turn on alerts" }).click();
    // the closed shadow root is out of reach for locators: click where a person sees the button
    const terms = await boxOf(page, "terms-box");
    await page.mouse.click(terms.x + terms.width - 50, terms.y + terms.height / 2);
    const publish = await boxOf(page, "#publish");
    await page.mouse.click(publish.x + 140, publish.y + 40);
  }

  it("the inner frame is cross-origin, the outer one is not", async () => {
    const page = await open();
    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("menuitem", { name: "Settings" }).click();
    await page.getByRole("tab", { name: "Integrations" }).click();
    await page.getByRole("button", { name: "Add connection" }).click();
    await inner(page).getByRole("button", { name: "Save connection" }).waitFor();
    const origins = page.frames().map((f) => new URL(f.url()).origin);
    expect(new Set(origins).size).toBe(2);
  });

  it("can be solved from the screen and the checker says so", { timeout: 30_000 }, async () => {
    const page = await open();
    expect((await nestedWorkspace.check(page)).ok).toBe(false);
    await saveConnection(page, "Europe (EU)");
    await finish(page);
    expect(await nestedWorkspace.check(page)).toMatchObject({ ok: true });
  });

  it("publishing with the wrong region does not count", { timeout: 30_000 }, async () => {
    const page = await open();
    await saveConnection(page, "United States (US)");
    await finish(page);
    expect((await nestedWorkspace.check(page)).ok).toBe(false);
  });
});
