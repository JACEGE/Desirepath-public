import { fail, pass, type Task } from "./types.js";

/**
 * Added 2026-12-12 (before any run). Requested target was Browserbase's own site; its terms of service
 * forbid robots on the whole "Platform" (browserbase.com), so this uses the public Playwright docs instead.
 */
export const docsDeep: Task = {
  id: "docs-deep",
  title: "Find a docs page buried 3+ steps deep",
  site: "https://playwright.dev/",
  trackFirst: true,
  startUrl: () => "https://playwright.dev/",
  goal: "Find the Playwright documentation page that explains how to test Chrome extensions and open it.",
  variables: {},
  allow: /(?!)/, // read-only: no click is ever allowed past the gate
  async check(page) {
    if (
      !page
        .url()
        .replace(/[?#].*$/, "")
        .endsWith("/docs/chrome-extensions")
    ) {
      return fail(`url is ${page.url()}`);
    }
    const h1 = (
      await page
        .locator("h1")
        .first()
        .innerText({ timeout: 2000 })
        .catch(() => "")
    ).trim();
    return h1 === "Chrome extensions" ? pass("Chrome extensions page open") : fail(`h1: ${h1}`);
  },
};
