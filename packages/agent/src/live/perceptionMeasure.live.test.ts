import { chromium } from "playwright";
import { describe, it } from "vitest";
import { toGoal, type Candidate } from "@desirepath/core";
import { DomPerceiver } from "@desirepath/perception";
import {
  DECIDE_SYSTEM,
  DEFAULT_MAX_CANDIDATES,
  decideUserText,
  selectCandidates,
} from "@desirepath/decision";
import { loadEnvFile } from "../providers/index.js";

// Measures what perception offers on real pages: candidates, perception time, prompt size and whether
// the goal's target is among the candidates the LLM rung would see. No agent run, no model call.
// Run with: DESIREPATH_MEASURE=1 pnpm vitest run packages/agent/src/live/perceptionMeasure.live.test.ts
loadEnvFile();
const enabled = process.env["DESIREPATH_MEASURE"] === "1";

type Site = { url: string; goal: string; target: RegExp };
const SITES: Site[] = [
  {
    url: "https://the-internet.herokuapp.com/",
    goal: "open the form authentication page",
    target: /^Form Authentication$/,
  },
  {
    url: "https://the-internet.herokuapp.com/tables",
    goal: "sort the table by last name",
    target: /^Last Name$/,
  },
  {
    url: "https://practicesoftwaretesting.com/",
    goal: "search for pliers",
    target: /search/i,
  },
  {
    url: "https://playwright.dev/",
    goal: "open the API reference for locators",
    target: /^API$/,
  },
  {
    url: "https://playwright.dev/docs/api/class-locator",
    goal: "find the locator method that returns the element text content",
    target: /^textContent$/,
  },
];

const out = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

describe.skipIf(!enabled)("perception measurement (real pages)", () => {
  it("prints candidates, time, prompt size and target visibility", async () => {
    const browser = await chromium.launch();
    const perceiver = new DomPerceiver();
    for (const site of SITES) {
      const page = await (
        await browser.newContext({ viewport: { width: 1280, height: 720 } })
      ).newPage();
      await page.goto(site.url, { waitUntil: "load" }).catch(() => undefined);
      await page.waitForTimeout(1500);
      const times: number[] = [];
      let candidates: Candidate[] = [];
      for (let i = 0; i < 3; i++) {
        const t0 = performance.now();
        candidates = await perceiver.perceive(page, new AbortController().signal);
        times.push(performance.now() - t0);
      }
      const goal = toGoal(site.goal);
      const { shown, omitted } = selectCandidates({
        goal,
        candidates,
        limit: DEFAULT_MAX_CANDIDATES,
      });
      const prompt = DECIDE_SYSTEM + decideUserText({ goal, candidates: shown, omitted });
      const generic = candidates.filter((c) => c.role === "generic").length;
      const below = candidates.filter((c) => c.status?.offscreen === true).length;
      const found = candidates.some((c) => site.target.test(c.name));
      const inShown = shown.some((c) => site.target.test(c.name));
      const inOldCut = candidates
        .slice(0, DEFAULT_MAX_CANDIDATES)
        .some((c) => site.target.test(c.name));
      const median = [...times].sort((a, b) => a - b)[1] ?? 0;
      out(
        `${site.url} | candidates=${candidates.length} offscreen=${below} scriptOnly=${generic} shown=${shown.length} omitted=${omitted} perceiveMs=${median.toFixed(0)} ` +
          `promptChars=${prompt.length} approxTokens=${Math.round(prompt.length / 4)} ` +
          `targetPerceived=${found} targetShown=${inShown} targetInDomOrderCut=${inOldCut}`,
      );
      await page.close();
    }
    await browser.close();
  }, 120_000);
});
