import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Budget, responseCost } from "./budget.js";
import type { OfferExtractor } from "./extractor.js";
import { isForbiddenRequest } from "./guard.js";
import { InputSchema } from "./input.js";
import type { Navigator, Visit } from "./navigator.js";
import { renderReport } from "./report.js";
import { runResearch } from "./runResearch.js";
import { ResultStore } from "./store.js";
import { item, offer } from "./testing.js";

const shop = (name: string) => ({ name, startUrl: `http://${name}.test/`, countryIsEu: true });
const input = InputSchema.parse({
  items: [item, { id: "gadget", name: "Gadget", optional: true }],
  shops: [shop("good"), shop("walled"), shop("broken")],
  destination: "Karlsruhe",
  latestDelivery: "2027-01-03",
  limits: { maxOffersPerItemAndShop: 2, maxMinutes: 5, maxUsd: 1 },
});

const visit = (url: string, extra: Partial<Visit> = {}): Visit => ({
  page: { url, title: "", text: "" },
  links: [],
  success: true,
  reason: "goal reached",
  blocked: false,
  ...extra,
});

const calls: string[] = [];
const navigator: Navigator = {
  async visit({ url }) {
    calls.push(url);
    if (url.includes("walled")) return visit(url, { blocked: true, reason: "blocked (HTTP 403)" });
    if (url.includes("broken")) throw new Error("net::ERR_FAILED\nstack");
    const links = [{ url: "http://good.test/widget-late", text: "Widget HS late" }];
    return visit(url, { links });
  },
};

const extractor: OfferExtractor = {
  async extract({ page, item: wanted }) {
    if (wanted.id !== "widget") return null;
    const late = page.url.endsWith("late") ? { latestDate: "2027-01-07", unitPriceEur: 1 } : {};
    return offer({ url: page.url, title: "A | [title]", ...late });
  },
};

let dir = "";
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "research-"));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const run = (budget: Budget, file: string) =>
  runResearch(input, {
    navigator,
    extractor,
    budget,
    store: new ResultStore(join(dir, file)),
    today: "2026-12-23",
    log: () => undefined,
    onProgress: async () => undefined,
  });

describe("runResearch", () => {
  it("reports the eligible offer, the rejected one and the unreadable shops, then resumes", async () => {
    const state = await run(new Budget(input.limits), "a.jsonl");
    const report = renderReport(input, state, "2026-12-23");
    expect(report).toContain("| 1 × Widget HS | good | <http://good.test/> | 12.50 € | 4.90 € |");
    expect(report).toContain("**Grand total incl. shipping: 17.40 €**");
    expect(report).toContain("too late: 2027-01-07");
    expect(report).toContain("- walled: blocked (HTTP 403)");
    expect(report).toContain("- broken, widget: net::ERR_FAILED");
    expect(report).toContain("- Gadget (optional):");
    expect(report).not.toContain("A | [title]");
    // The blocked shop is asked once, not again for the second item.
    expect(calls.filter((url) => url.includes("walled"))).toHaveLength(1);

    calls.length = 0;
    await run(new Budget(input.limits), "a.jsonl");
    expect(calls.every((url) => url.includes("broken"))).toBe(true);
  });

  it("stops at the cost limit and still reports", async () => {
    const budget = new Budget(input.limits);
    budget.add(2);
    const state = await run(budget, "b.jsonl");
    expect(state.stoppedBy).toBe("cost limit of 1 USD reached");
    expect(renderReport(input, state, "2026-12-23")).toContain("Partial report");
  });
});

describe("limits and safety", () => {
  it("prices model responses", () => {
    const body = { usage: { input_tokens: 1_000_000, output_tokens: 1_000_000 } };
    expect(responseCost("api.anthropic.com", body)).toBeCloseTo(0.6);
    expect(responseCost("api.anthropic.com", {})).toBe(0);
  });

  it("forbids cart, login and order requests but not searches", () => {
    expect(isForbiddenRequest("POST", "https://s.test/cart/add")).toBe(true);
    expect(isForbiddenRequest("GET", "https://s.test/?add-to-cart=4")).toBe(true);
    expect(isForbiddenRequest("POST", "https://s.test/account/login")).toBe(true);
    expect(isForbiddenRequest("POST", "https://search.test/1/indexes/query")).toBe(false);
    expect(isForbiddenRequest("GET", "https://s.test/search?q=order")).toBe(false);
  });
});
