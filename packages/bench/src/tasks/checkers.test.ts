import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isSortedAscending, parseMoney, queryParams, sameText } from "./checkHelpers.js";
import { iframeEditor } from "./iframeEditor.js";
import { login } from "./login.js";
import { nestedWorkspace } from "./nestedWorkspace.js";
import { saucedemo } from "./saucedemo.js";
import { tables } from "./tables.js";
import { todomvc } from "./todomvc.js";
import { toolshop } from "./toolshop.js";
import { webForm } from "./webForm.js";
import { docsDeep } from "./docsDeep.js";
import type { Task } from "./types.js";

describe("check helpers", () => {
  it("parses money", () => {
    expect(parseMoney("$1,234.50")).toBe(1234.5);
    expect(parseMoney("n/a")).toBeNaN();
  });
  it("isSortedAscending needs a real ascending order", () => {
    expect(isSortedAscending([50, 50, 51, 100])).toBe(true);
    expect(isSortedAscending([100, 51, 50])).toBe(false);
    expect(isSortedAscending([50, 51, 100, 50])).toBe(false);
    expect(isSortedAscending([5, 5, 5])).toBe(false);
    expect(isSortedAscending([1, NaN])).toBe(false);
    expect(isSortedAscending([])).toBe(false);
  });
  it("collects repeated query keys", () => {
    expect(queryParams("http://x/a?k=1&k=2&z=%20q")).toEqual({ k: ["1", "2"], z: [" q"] });
  });
  it("compares text modulo whitespace", () => {
    expect(sameText(" a \n b ", "a b")).toBe(true);
    expect(sameText("a", "b")).toBe(false);
  });
});

// The checkers run on static pages served from memory (no network): the URL is faked with route().
describe("task checkers", () => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await chromium.launch();
  });
  afterAll(async () => {
    await browser.close();
  });

  async function pageAt(url: string, html: string): Promise<Page> {
    const page = await (await browser.newContext()).newPage();
    await page.route("**/*", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: html }),
    );
    await page.goto(url);
    return page;
  }
  const verdict = async (task: Task, page: Page): Promise<boolean> => (await task.check(page)).ok;

  it("saucedemo: only the overview with exactly the backpack passes", async () => {
    const html = (items: string[]) =>
      items
        .map((i) => `<div class="cart_item"><div class="inventory_item_name">${i}</div></div>`)
        .join("");
    const url = "https://www.saucedemo.com/checkout-step-two.html";
    expect(await verdict(saucedemo, await pageAt(url, html(["Sauce Labs Backpack"])))).toBe(true);
    expect(
      await verdict(
        saucedemo,
        await pageAt(url, html(["Sauce Labs Backpack", "Sauce Labs Bike Light"])),
      ),
    ).toBe(false);
    expect(
      await verdict(
        saucedemo,
        await pageAt(
          "https://www.saucedemo.com/checkout-complete.html",
          html(["Sauce Labs Backpack"]),
        ),
      ),
    ).toBe(false);
  });

  it("login: needs /secure and the flash text", async () => {
    const ok = `<div id="flash">You logged into a secure area!</div>`;
    expect(await verdict(login, await pageAt("https://x.test/secure", ok))).toBe(true);
    expect(await verdict(login, await pageAt("https://x.test/login", ok))).toBe(false);
    expect(
      await verdict(
        login,
        await pageAt("https://x.test/secure", `<div id="flash">Your username is invalid!</div>`),
      ),
    ).toBe(false);
  });

  it("tables: ascending due column passes, original order and descending fail", async () => {
    const table = (v: string[]) =>
      `<table id="table1"><tbody>${v.map((d) => `<tr><td>x</td><td>y</td><td>z</td><td>${d}</td></tr>`).join("")}</tbody></table>`;
    const url = "https://x.test/tables";
    expect(
      await verdict(tables, await pageAt(url, table(["$50.00", "$50.00", "$51.00", "$100.00"]))),
    ).toBe(true);
    expect(
      await verdict(tables, await pageAt(url, table(["$50.00", "$51.00", "$100.00", "$50.00"]))),
    ).toBe(false);
    expect(await verdict(tables, await pageAt(url, table(["$100.00", "$51.00", "$50.00"])))).toBe(
      false,
    );
  });

  it("web-form: all five values must be in the query string", async () => {
    const base = "https://x.test/submitted-form.html";
    const good = `${base}?my-text=Ada+Lovelace&my-password=s3cret-pass&my-textarea=Benchmark+run&my-select=2&my-check=on&my-check=on`;
    expect(await verdict(webForm, await pageAt(good, "<p>ok</p>"))).toBe(true);
    expect(
      await verdict(webForm, await pageAt(good.replace("my-select=2", "my-select=1"), "<p>ok</p>")),
    ).toBe(false);
    expect(
      await verdict(
        webForm,
        await pageAt(good.replace("&my-check=on&my-check=on", "&my-check=on"), "<p>ok</p>"),
      ),
    ).toBe(false);
    expect(await verdict(webForm, await pageAt("https://x.test/web-form.html", "<p>ok</p>"))).toBe(
      false,
    );
  });

  it("todomvc: needs the active filter, 3 stored todos and only one completed", async () => {
    const set = async (done: string[], shown: string[], hash: string) => {
      const page = await pageAt(
        `https://x.test/todomvc/${hash}`,
        `<ul class="todo-list">${shown.map((s) => `<li><label>${s}</label></li>`).join("")}</ul>`,
      );
      const todos = ["buy milk", "walk the dog", "write report"].map((title) => ({
        title,
        completed: done.includes(title),
      }));
      await page.evaluate((t) => localStorage.setItem("react-todos", JSON.stringify(t)), todos);
      return page;
    };
    expect(
      await verdict(todomvc, await set(["walk the dog"], ["buy milk", "write report"], "#/active")),
    ).toBe(true);
    expect(
      await verdict(
        todomvc,
        await set(["walk the dog"], ["buy milk", "write report"], "#/completed"),
      ),
    ).toBe(false);
    expect(
      await verdict(todomvc, await set(["buy milk"], ["walk the dog", "write report"], "#/active")),
    ).toBe(false);
    expect(
      await verdict(
        todomvc,
        await set([], ["buy milk", "walk the dog", "write report"], "#/active"),
      ),
    ).toBe(false);
  });

  it("toolshop: exactly one Thor Hammer in the cart", async () => {
    const cart = (names: string[]) =>
      names.map((n) => `<span data-test="product-title">${n}</span>`).join("");
    expect(
      await verdict(toolshop, await pageAt("https://x.test/checkout", cart(["Thor Hammer"]))),
    ).toBe(true);
    expect(
      await verdict(
        toolshop,
        await pageAt("https://x.test/checkout", cart(["Thor Hammer", "Claw Hammer"])),
      ),
    ).toBe(false);
    expect(await verdict(toolshop, await pageAt("https://x.test/", cart(["Thor Hammer"])))).toBe(
      false,
    );
  });

  it("iframe-editor: the editor body must equal the sentence", async () => {
    const frame = (t: string) => `<iframe srcdoc="<body>${t}</body>"></iframe>`;
    expect(
      await verdict(
        iframeEditor,
        await pageAt("https://x.test/iframe", frame("Hello from the benchmark")),
      ),
    ).toBe(true);
    expect(
      await verdict(
        iframeEditor,
        await pageAt("https://x.test/iframe", frame("Hello from the benchmark and more")),
      ),
    ).toBe(false);
  });

  it("docs-deep: right URL and heading", async () => {
    expect(
      await verdict(
        docsDeep,
        await pageAt("https://x.test/docs/chrome-extensions#a", "<h1>Chrome extensions</h1>"),
      ),
    ).toBe(true);
    expect(
      await verdict(
        docsDeep,
        await pageAt("https://x.test/docs/chrome-extensions", "<h1>Other</h1>"),
      ),
    ).toBe(false);
    expect(
      await verdict(
        docsDeep,
        await pageAt("https://x.test/docs/intro", "<h1>Chrome extensions</h1>"),
      ),
    ).toBe(false);
  });

  it("nested-workspace: only a fully published result with the right connection passes", async () => {
    const page = await pageAt("http://x.test/nested-workspace.html", "<p>x</p>");
    const withResult = async (r: unknown): Promise<boolean> => {
      await page.evaluate(`window.__result = ${JSON.stringify(r)}`);
      return verdict(nestedWorkspace, page);
    };
    const full = {
      published: true,
      connection: { name: "Acme Labs", region: "eu", sync: true },
      alerts: true,
      terms: true,
    };
    expect(await withResult(full)).toBe(true);
    expect(await withResult(null)).toBe(false);
    expect(
      await withResult({ ...full, connection: { name: "Acme Labs", region: "us", sync: true } }),
    ).toBe(false);
    expect(await withResult({ ...full, terms: false })).toBe(false);
  });
});
