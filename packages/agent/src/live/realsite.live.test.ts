import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Agent } from "../Agent.js";
import { createDefaultDeps, loadEnvFile } from "../providers/index.js";
import { formatRow } from "./liveDemo.js";

// Real-site demo on saucedemo.com, a public shop made for testing automation (official test logins).
// Run with: DESIREPATH_REAL=1 pnpm vitest run packages/agent/src/live/realsite.live.test.ts
loadEnvFile();
const enabled = process.env["DESIREPATH_REAL"] === "1" && Boolean(process.env["ANTHROPIC_API_KEY"]);

const out = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

const GOAL =
  "log in, add the Sauce Labs Backpack to the cart, open the cart, check out, " +
  "fill in the shipping information and continue to the order overview";

const VARIABLES = {
  username: "standard_user",
  password: "secret_sauce",
  firstName: "Ada",
  lastName: "Lovelace",
  postalCode: "10115",
};

describe.skipIf(!enabled)("real site: saucedemo.com checkout", () => {
  let browser: Browser;
  const dbDir = enabled ? mkdtempSync(join(tmpdir(), "desirepath-real-")) : "";
  beforeAll(async () => {
    browser = await chromium.launch();
  });
  afterAll(async () => {
    await browser.close();
    if (dbDir) rmSync(dbDir, { recursive: true, force: true });
  });

  it("learns the checkout, then replays it", async () => {
    const defaults = createDefaultDeps({
      env: process.env,
      logger: { warn: (m) => out(`warn: ${m}`) },
    });
    const config = { dbPath: join(dbDir, "saucedemo.db"), variables: VARIABLES };
    for (const run of [1, 2]) {
      const page = await (await browser.newContext()).newPage();
      await page.goto("https://www.saucedemo.com/");
      const before = defaults.usage.jevCalls;
      const agent = new Agent(page, config, {
        ...defaults.deps,
        isDone: async (p) =>
          p.url().includes("checkout-step-two.html") &&
          (await p.getByText("Sauce Labs Backpack").count()) > 0,
      });
      const result = await agent.run(GOAL);
      agent.close();
      out(
        formatRow({
          run,
          scenario: "saucedemo checkout",
          jevCalls: defaults.usage.jevCalls - before,
          result,
        }),
      );
      out(`  final url: ${page.url()}`);
      for (const t of result.transitions) {
        const a = t.action as {
          kind: string;
          target?: { role?: string; name?: string };
          value?: string;
        };
        out(`  - ${a.kind} ${a.target?.role ?? ""} "${a.target?.name ?? ""}" ${a.value ?? ""}`);
      }
      expect(result.success, `run ${run}`).toBe(true);
    }
  }, 600_000);
});
