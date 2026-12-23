import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser } from "playwright";
import { createFakeLanguageModel } from "@desirepath/decision/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentNavigator } from "./agentNavigator.js";
import { Budget } from "./budget.js";
import { LlmOfferExtractor } from "./extractor.js";
import { startFixtureShops } from "./fixtureServer.js";
import { InputSchema } from "./input.js";
import { renderReport } from "./report.js";
import { runResearch } from "./runResearch.js";
import { ResultStore } from "./store.js";
import { item, modelAnswer } from "./testing.js";

let shops: Awaited<ReturnType<typeof startFixtureShops>>;
let browser: Browser;
let dir = "";

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "research-e2e-"));
  shops = await startFixtureShops();
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser.close();
  shops.close();
  await rm(dir, { recursive: true, force: true });
});

/** Beta is cheaper but takes two weeks. */
const extractionModel = createFakeLanguageModel((prompt) =>
  prompt.includes("Sofort verfügbar")
    ? modelAnswer({
        unitPriceEur: 10,
        priceQuote: "10,00 €",
        shippingEur: 3,
        shippingQuote: "Versand 3,00 €",
        stockQuote: "Sofort verfügbar",
        deliveryText: "Lieferzeit 2 Wochen",
      })
    : modelAnswer({ isProductPage: prompt.includes("Auf Lager") }),
);

describe("two fixture shops", () => {
  it("reports the offer that arrives in time and rejects the cheaper late one", async () => {
    const input = InputSchema.parse({
      items: [item],
      shops: ["alpha-product", "beta-product"].map((name) => ({
        name,
        startUrl: `${shops.base}/${name}.html`,
        countryIsEu: true,
      })),
      destination: "Karlsruhe",
      latestDelivery: "2027-01-03",
      limits: { maxOffersPerItemAndShop: 1, maxMinutes: 2, maxUsd: 1 },
    });
    // Without rungs the agent gives up at once: the start page itself is read.
    const navigator = new AgentNavigator({
      page: await browser.newPage(),
      config: { dbPath: ":memory:", maxSteps: 1, recovery: { enabled: false } },
      deps: {
        rungs: [],
        textFiller: { resolve: async () => ({ value: "", usedLlm: false }) },
        isDone: async () => true,
      },
    });
    const state = await runResearch(input, {
      navigator,
      extractor: new LlmOfferExtractor(extractionModel),
      store: new ResultStore(join(dir, "results.jsonl")),
      budget: new Budget(input.limits),
      today: "2026-12-23",
      log: () => undefined,
      onProgress: async () => undefined,
    });
    const report = renderReport(input, state, "2026-12-23");
    expect(report).toContain("**Grand total incl. shipping: 17.40 €**");
    expect(report).toContain("too late: 2027-01-13");
  });
});
