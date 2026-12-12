import { fail, pass, type Task } from "./types.js";

/**
 * HOLD-OUT set (added 2026-12-12, never run by either system so far). Not part of the default selection:
 * they exist to detect overfitting once desirepath has been changed after the first baseline. Run them only
 * deliberately (BENCH_HOLDOUT=1). Checkers are validated by script (`pnpm bench:verify`), no agent has seen them.
 */
const NEVER = /(?!)/; // read-only goals: no click is ever allowed past the gate

export const holdNavigation: Task = {
  id: "holdout-navigation",
  title: "Hold-out: plain navigation with a tag filter and pagination",
  site: "https://quotes.toscrape.com/",
  startUrl: () => "https://quotes.toscrape.com/",
  goal: "Show the quotes tagged 'love' and go to the next page of them.",
  variables: {},
  allow: NEVER,
  async check(page) {
    return page.url().endsWith("/tag/love/page/2/")
      ? pass("tag love, page 2")
      : fail(`url is ${page.url()}`);
  },
};

export const holdSearch: Task = {
  id: "holdout-search",
  title: "Hold-out: documentation search",
  site: "https://docs.python.org/3/",
  startUrl: () => "https://docs.python.org/3/",
  goal: "Use the documentation search to find the page of the textwrap module and open it.",
  variables: {},
  allow: NEVER,
  async check(page) {
    const path = page.url().replace(/[?#].*$/, "");
    return path.endsWith("/3/library/textwrap.html")
      ? pass("textwrap module page open")
      : fail(`url is ${page.url()}`);
  },
};

export const holdForm: Task = {
  id: "holdout-form",
  title: "Hold-out: form that submits to a second page",
  site: "https://httpbin.org/forms/post",
  startUrl: () => "https://httpbin.org/forms/post",
  goal:
    "Fill in the pizza order: customer name Ada Lovelace, telephone 5550100, email ada@example.com, " +
    "size Medium, toppings Bacon and Cheese, then submit the order.",
  variables: {},
  allow: /\bsubmit\b/i,
  async check(page) {
    if (new URL(page.url()).pathname !== "/post") return fail(`url is ${page.url()}`);
    const text = await page
      .locator("body")
      .innerText({ timeout: 3000 })
      .catch(() => "");
    let form: Record<string, string | string[]> = {};
    try {
      form = (JSON.parse(text) as { form?: typeof form }).form ?? {};
    } catch {
      return fail("response is not JSON");
    }
    const toppings = [form["topping"] ?? []].flat().sort();
    const ok =
      form["custname"] === "Ada Lovelace" &&
      form["custtel"] === "5550100" &&
      form["custemail"] === "ada@example.com" &&
      form["size"] === "medium" &&
      toppings.join(",") === "bacon,cheese";
    return ok ? pass("order echoed with all values") : fail(JSON.stringify(form));
  },
};

export const holdDeepLink: Task = {
  id: "holdout-deep-link",
  title: "Hold-out: category then product page",
  site: "https://books.toscrape.com/",
  startUrl: () => "https://books.toscrape.com/",
  goal: "Open the Travel category and open the book 'It's Only the Himalayas'.",
  variables: {},
  allow: NEVER,
  async check(page) {
    const h1 = (
      await page
        .locator("h1")
        .first()
        .innerText({ timeout: 2000 })
        .catch(() => "")
    ).trim();
    return page.url().includes("/catalogue/its-only-the-himalayas_") &&
      h1 === "It's Only the Himalayas"
      ? pass("book page open")
      : fail(`url is ${page.url()}, h1 ${h1}`);
  },
};

export const HOLDOUT: readonly Task[] = [holdNavigation, holdSearch, holdForm, holdDeepLink];
