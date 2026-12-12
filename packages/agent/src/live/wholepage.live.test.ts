import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Agent } from "../Agent.js";
import { createDefaultDeps, loadEnvFile } from "../providers/index.js";

// Whole-page perception on real sites (docs/decisions/010-whole-page-perception.md): below-the-fold
// targets, script-only table headers, Enter in a todo field, a search box far down the page.
// Run with: DESIREPATH_WHOLEPAGE=1 pnpm vitest run packages/agent/src/live/wholepage.live.test.ts
// Public practice sites only, no purchases, no real accounts. Never prints key values.
loadEnvFile(process.env["DESIREPATH_ENV_FILE"]); // default: <repo>/.env; a worktree passes the main checkout's file
const enabled =
  process.env["DESIREPATH_WHOLEPAGE"] === "1" && Boolean(process.env["ANTHROPIC_API_KEY"]);

/** Hard limits of the whole file (runs include replays). Haiku-class prices: 1 / 5 USD per million tokens. */
const MAX_RUNS = 25;
const MAX_USD = 0.5;
const PRICE_IN = 1 / 1_000_000;
const PRICE_OUT = 5 / 1_000_000;
const meter = { runs: 0, input: 0, output: 0 };
const spent = (): number => meter.input * PRICE_IN + meter.output * PRICE_OUT;

const out = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

/** Adds up the token usage Anthropic reports in each response; reads nothing else, logs no headers. */
function meterFetch(): () => void {
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const response = await original(input, init);
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("api.anthropic.com")) {
      const body: unknown = await response
        .clone()
        .json()
        .catch(() => undefined);
      const usage = (body as { usage?: { input_tokens?: number; output_tokens?: number } })?.usage;
      meter.input += usage?.input_tokens ?? 0;
      meter.output += usage?.output_tokens ?? 0;
    }
    return response;
  };
  return () => {
    globalThis.fetch = original;
  };
}

type Site = {
  name: string;
  url: string;
  goal: string;
  variables?: Record<string, string>;
  isDone: (page: Page) => Promise<boolean>;
  /** Run again with the learned graph and expect 0 model calls. */
  replay: boolean;
};

const SITES: Site[] = [
  {
    name: "herokuapp: link at y=1034",
    url: "https://the-internet.herokuapp.com/",
    goal: "open the Form Authentication page",
    isDone: async (p) => p.url().endsWith("/login"),
    replay: true,
  },
  {
    name: "herokuapp: script-only sortable header",
    url: "https://the-internet.herokuapp.com/tables",
    goal: "sort the first table by last name",
    isDone: async (p) =>
      (await p.locator("#table1 tbody tr:first-child td:first-child").textContent()) === "Bach",
    replay: false,
  },
  {
    name: "todomvc: type, Enter, type the next",
    url: "https://demo.playwright.dev/todomvc/",
    goal: 'add two todo items: first "buy milk", then "walk the dog"',
    isDone: async (p) => (await p.locator(".todo-list li").count()) >= 2,
    replay: false,
  },
  {
    name: "practicesoftwaretesting: search field at y=868",
    url: "https://practicesoftwaretesting.com/",
    goal: "search for pliers",
    variables: { search: "pliers" },
    isDone: async (p) => (await p.getByText(/Searched for: pliers/i).count()) > 0,
    replay: true,
  },
  {
    name: "playwright.dev: open the Locator API page",
    url: "https://playwright.dev/",
    goal: "open the API reference page of the Locator class",
    isDone: async (p) => p.url().includes("/docs/api/class-locator"),
    replay: false,
  },
  {
    name: "saucedemo: login",
    url: "https://www.saucedemo.com/",
    goal: "log in",
    variables: { username: "standard_user", password: "secret_sauce" },
    isDone: async (p) => p.url().includes("/inventory.html"),
    replay: true,
  },
];

describe.skipIf(!enabled)("whole-page perception on real sites", () => {
  let browser: Browser;
  let restore = (): void => undefined;
  const dbDir = enabled ? mkdtempSync(join(tmpdir(), "desirepath-wholepage-")) : "";
  beforeAll(async () => {
    browser = await chromium.launch();
    restore = meterFetch();
  });
  afterAll(async () => {
    restore();
    await browser.close();
    if (dbDir) rmSync(dbDir, { recursive: true, force: true });
    out(
      `TOTAL runs=${meter.runs} in=${meter.input} out=${meter.output} approxUSD=${spent().toFixed(4)}`,
    );
  });

  for (const site of SITES) {
    it(
      site.name,
      async () => {
        const defaults = createDefaultDeps({ env: process.env, logger: { warn: () => undefined } });
        const config = {
          dbPath: join(dbDir, `${site.name.replace(/\W+/g, "-")}.db`),
          variables: site.variables,
        };
        for (const run of site.replay ? [1, 2] : [1]) {
          expect(meter.runs, "run budget").toBeLessThan(MAX_RUNS);
          expect(spent(), "cost budget").toBeLessThan(MAX_USD);
          meter.runs += 1;
          const page = await (
            await browser.newContext({ viewport: { width: 1280, height: 720 } })
          ).newPage();
          await page.goto(site.url, { waitUntil: "load" });
          await page.waitForTimeout(1500);
          const before = { in: meter.input, out: meter.output, jev: defaults.usage.jevCalls };
          const started = performance.now();
          const agent = new Agent(page, config, { ...defaults.deps, isDone: site.isDone });
          const result = await agent.run(site.goal);
          agent.close();
          out(
            `LIVE ${site.name} run ${run}: success=${result.success} steps=${result.steps} llmCalls=${result.llmCalls} ` +
              `jevCalls=${defaults.usage.jevCalls - before.jev} tokensIn=${meter.input - before.in} ` +
              `tokensOut=${meter.output - before.out} ms=${Math.round(performance.now() - started)} reason=${result.reason}`,
          );
          out(
            `  path: ${result.transitions
              .map(
                (t) =>
                  `${t.action.kind}:${"target" in t.action ? t.action.target.name : ""}:${t.decidedBy}`,
              )
              .join(" > ")}`,
          );
          if (run === 2) expect(result.llmCalls, "replay uses no model").toBe(0);
          await page.context().close();
          await new Promise((resolve) => setTimeout(resolve, 2000));
        }
      },
      300_000,
    );
  }
});
