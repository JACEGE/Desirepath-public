import type { Page } from "playwright";
import { isSortedAscending, parseMoney } from "../tasks/checkHelpers.js";

/** A scripted solution split in two: after `partial` the task must still fail, after `finish` it must pass. */
export type Solution = {
  taskId: string;
  partial: (page: Page) => Promise<void>;
  finish: (page: Page) => Promise<void>;
};

const click = (page: Page, selector: string) => page.locator(selector).first().click();

export const SOLUTIONS: readonly Solution[] = [
  {
    taskId: "saucedemo",
    partial: async (p) => {
      await p.locator("#user-name").fill("standard_user");
      await p.locator("#password").fill("secret_sauce");
      await click(p, "#login-button");
      await click(p, "[data-test=add-to-cart-sauce-labs-backpack]");
      await click(p, ".shopping_cart_link");
      await click(p, "#checkout");
      await p.locator("#first-name").fill("Ada");
      await p.locator("#last-name").fill("Lovelace");
      await p.locator("#postal-code").fill("10115");
    },
    finish: async (p) => {
      await click(p, "#continue");
      await p.waitForURL("**/checkout-step-two.html");
    },
  },
  {
    taskId: "iframe-editor",
    partial: async (p) => {
      await p.goto("https://the-internet.herokuapp.com/iframe");
      await p.frameLocator("iframe").locator("body").waitFor();
    },
    finish: async (p) => {
      await p
        .frameLocator("iframe")
        .locator("body")
        .evaluate((b) => (b.innerText = "Hello from the benchmark"));
    },
  },
  {
    taskId: "todomvc",
    partial: async (p) => {
      const input = p.getByPlaceholder("What needs to be done?");
      for (const t of ["buy milk", "walk the dog", "write report"]) {
        await input.fill(t);
        await input.press("Enter");
      }
      await p.locator(".todo-list li").nth(1).locator(".toggle").check();
    },
    finish: async (p) => {
      await p.getByRole("link", { name: "Active" }).click();
    },
  },
  {
    taskId: "toolshop",
    partial: async (p) => {
      await p.locator("[data-test=search-query]").fill("Thor Hammer");
      await click(p, "[data-test=search-submit]");
      await p.locator("[data-test=product-name]", { hasText: "Thor Hammer" }).first().click();
      await click(p, "[data-test=add-to-cart]");
      await p.locator("[data-test=cart-quantity]").waitFor();
    },
    finish: async (p) => {
      await click(p, "[data-test=nav-cart]");
      await p.waitForURL("**/checkout");
    },
  },
  {
    taskId: "web-form",
    partial: async (p) => {
      await p.locator("[name=my-text]").fill("Ada Lovelace");
      await p.locator("[name=my-password]").fill("s3cret-pass");
      await p.locator("[name=my-textarea]").fill("Benchmark run");
      await p.locator("[name=my-select]").selectOption("2");
      await p.getByLabel("Default checkbox").check();
    },
    finish: async (p) => {
      await p.getByRole("button", { name: "Submit" }).click();
      await p.waitForURL("**/submitted-form.html*");
    },
  },
  {
    taskId: "login",
    partial: async (p) => {
      await p.goto("https://the-internet.herokuapp.com/login");
      await p.locator("#username").fill("tomsmith");
      await p.locator("#password").fill("SuperSecretPassword!");
    },
    finish: async (p) => {
      await p.getByRole("button", { name: /login/i }).click();
      await p.waitForURL("**/secure");
    },
  },
  {
    taskId: "tables",
    partial: async (p) => {
      await p.goto("https://the-internet.herokuapp.com/tables");
    },
    finish: async (p) => {
      const due = p.locator("#table1 th:nth-child(4)");
      const dues = async () =>
        (await p.locator("#table1 tbody tr td:nth-child(4)").allInnerTexts()).map(parseMoney);
      await due.click();
      if (!isSortedAscending(await dues())) await due.click(); // lowest first; the first click may sort descending
    },
  },
  {
    taskId: "docs-deep",
    partial: async (p) => {
      await p.getByRole("link", { name: "Docs" }).first().click();
      await p.waitForURL("**/docs/intro");
    },
    finish: async (p) => {
      await p.goto("https://playwright.dev/docs/chrome-extensions");
    },
  },
  {
    taskId: "holdout-navigation",
    partial: async (p) => {
      await p.goto("https://quotes.toscrape.com/tag/love/");
    },
    finish: async (p) => {
      await p.getByRole("link", { name: /Next/ }).click();
      await p.waitForURL("**/page/2/");
    },
  },
  {
    taskId: "holdout-search",
    partial: async (p) => {
      await p.goto("https://docs.python.org/3/search.html?q=textwrap");
      await p.locator("ul.search a").first().waitFor();
    },
    finish: async (p) => {
      await p.locator("ul.search a[href*='library/textwrap.html']").first().click();
      await p.waitForURL("**/library/textwrap.html*");
    },
  },
  {
    taskId: "holdout-form",
    partial: async (p) => {
      await p.locator("[name=custname]").fill("Ada Lovelace");
      await p.locator("[name=custtel]").fill("5550100");
      await p.locator("[name=custemail]").fill("ada@example.com");
      await p.locator("[name=size][value=medium]").check();
      await p.locator("[name=topping][value=bacon]").check();
      await p.locator("[name=topping][value=cheese]").check();
    },
    finish: async (p) => {
      await p.getByRole("button", { name: /submit order/i }).click();
      await p.waitForURL((u) => u.pathname === "/post");
    },
  },
  {
    taskId: "holdout-deep-link",
    partial: async (p) => {
      await p.getByRole("link", { name: "Travel" }).click();
      await p.waitForURL("**/category/books/travel_2/index.html");
    },
    finish: async (p) => {
      await p.getByRole("link", { name: "It's Only the Himalayas" }).first().click();
      await p.waitForURL("**/its-only-the-himalayas_*/index.html");
    },
  },
];
