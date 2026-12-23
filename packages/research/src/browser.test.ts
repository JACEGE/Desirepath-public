import { chromium, type Browser, type Page } from "playwright";
import { LlmDecisionModel, LlmGoalJudge, LlmTextFiller, DONE_MARKER } from "@desirepath/decision";
import { createFakeLanguageModel } from "@desirepath/decision/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentNavigator } from "./agentNavigator.js";
import { startFixtureShops } from "./fixtureServer.js";
import { guardContext } from "./guard.js";
import { looksBlocked } from "./pageEvidence.js";

let shops: Awaited<ReturnType<typeof startFixtureShops>>;
let browser: Browser;
let page: Page;

/** Answers every decision with the search box, then the search button. */
const model = createFakeLanguageModel((prompt) => {
  if (prompt.includes(DONE_MARKER)) return { done: prompt.includes("Lieferzeit"), reason: "s" };
  const id = (role: string) =>
    prompt
      .split("\n")
      .find((l) => l.includes(`| ${role} |`))
      ?.match(/^- (\S+)/)?.[1] ?? null;
  if (prompt.includes('"In den Warenkorb"'))
    return { candidateId: null, confidence: 0, reason: "" };
  const filled = prompt.includes("fill");
  const step = filled && prompt.includes("Widget") ? id("button") : id("searchbox");
  return {
    candidateId: step,
    confidence: 0.9,
    reason: "scripted",
    variable: null,
    value: "Widget",
  };
});

beforeAll(async () => {
  shops = await startFixtureShops();
  browser = await chromium.launch();
  const context = await browser.newContext();
  await guardContext(context, 0);
  page = await context.newPage();
});

afterAll(async () => {
  await browser.close();
  shops.close();
});

const navigator = () =>
  new AgentNavigator({
    page,
    config: { dbPath: ":memory:", maxSteps: 3, recovery: { enabled: false } },
    deps: {
      rungs: [{ name: "llm", model: new LlmDecisionModel({ model }) }],
      textFiller: new LlmTextFiller({ model }),
      goalJudge: new LlmGoalJudge({ model }),
    },
  });

const signal = () => new AbortController().signal;

describe("on the fixture shops", () => {
  it("reads JSON-LD, visible text and links", async () => {
    const visit = await navigator().visit({
      url: `${shops.base}/alpha-product.html`,
      signal: signal(),
    });
    expect(visit.page.text).toMatch(/^\{ ?"@type": "Product"/);
    expect(visit.page.text).toContain("Lieferzeit 1-3 Werktage");
    expect(visit.links.map((l) => l.text)).toContain("Versand & Lieferung");
    expect(visit.blocked).toBe(false);
  });

  it("cannot put into the cart, buy or log in", async () => {
    await page.goto(`${shops.base}/alpha-product.html`);
    await page.getByRole("button", { name: "In den Warenkorb" }).click();
    await page.getByRole("link", { name: "Jetzt kaufen" }).click();
    await page.getByRole("button", { name: "Anmelden" }).click();
    await page.evaluate(`fetch("/cart/add", { method: "POST" }).catch(() => null)`);
    expect(shops.writes).toEqual([]);
    expect(page.url()).toBe(`${shops.base}/alpha-product.html`);
    expect(await page.title()).toBe("Widget HS - Alpha Shop");
    await page.getByRole("button", { name: "Details" }).click();
    expect(await page.title()).toBe("details open");
  });

  it("navigates with the agent from the start page to a product", async () => {
    const visit = await navigator().visit({
      url: `${shops.base}/alpha.html`,
      goal: 'Search for "Widget" and open the product page',
      signal: signal(),
    });
    expect(visit.page.url).toContain("alpha-product.html");
    expect(shops.writes).toEqual([]);
  });

  it("recognizes a wall but not a shop that mentions captchas", () => {
    expect(looksBlocked(200, { url: "http://shop/", title: "Just a moment...", text: "" })).toBe(
      true,
    );
    expect(looksBlocked(429, { url: "http://shop/", title: "", text: "" })).toBe(true);
    expect(
      looksBlocked(200, {
        url: "http://shop/",
        title: "Shop",
        text: `captcha ${"x".repeat(2000)}`,
      }),
    ).toBe(false);
  });
});
