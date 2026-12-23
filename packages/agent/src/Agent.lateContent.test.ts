import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { ContentWait } from "./ContentWait.js";
import { Executor } from "./Executor.js";
import { StepActor } from "./StepActor.js";
import { silentLogger } from "@desirepath/decision";
import { type Harness, startHarness } from "./testing/harness.js";
import { runScripted } from "./testing/scriptAnswers.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

async function open(query: string, path = "late-content.html"): Promise<Page> {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/${path}?${query}`);
  return page;
}

/** Clicks with the run's shared wait; returns how long the step took. */
async function click(page: Page, name: string, content = new ContentWait()): Promise<number> {
  const actor = new StepActor({
    page,
    executor: new Executor(page),
    timeouts: { actionMs: 5000, settleMs: 5000 },
    logger: silentLogger,
    content,
  });
  const exec = { kind: "click", locator: `role=link[name="${name}"s]` } as const;
  const outcome = await actor.act({ exec, role: "link" }, new AbortController().signal);
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.durationMs;
}

describe("a page whose content is not there yet", () => {
  for (const how of ["empty", "plain", "text", "skeleton", "busy"]) {
    it(`is not planned before it is (${how})`, async () => {
      const { result, planner } = await runScripted({
        page: await open(`how=${how}`),
        plans: [
          [{ kind: "click", target: "Prices" }],
          [{ kind: "click", target: "Ask about prices" }],
          "done",
        ],
        answers: [],
      });
      expect(result).toMatchObject({ success: true, steps: 2, llmCalls: 3 });
      expect(planner.requests[1]?.page.text).toContain("All about prices");
      expect(planner.requests[1]?.candidates.map((c) => c.name)).toContain("Ask about prices");
    }, 30_000);
  }

  it("is waited for at the start of a run, too", async () => {
    const page = await h.newPage();
    await page.setContent(`<nav><a href="#a">Team</a></nav><main></main><script>
      setTimeout(() => (document.querySelector("main").textContent = "Here we are"), 700);</script>`);
    const { planner } = await runScripted({ page, plans: ["done"], answers: [] });
    expect(planner.requests[0]?.page.text).toContain("Here we are");
  }, 30_000);

  it("costs nothing on complete pages, whatever they show less than before", async () => {
    const wait = new ContentWait();
    const complete = await open("how=old");
    expect(await click(complete, "Prices", wait)).toBeLessThan(700);
    const page = await h.newPage();
    for (const [name, html] of [
      ["nothing found", `<main><p>No results</p></main>`],
      ["only fields", `<main><input aria-label="Code"></main>`],
      ["only a picture", `<main><canvas width="80" height="40"></canvas></main>`],
      ["an unused main", `<main></main><div>All the content of this page is in here</div>`],
      ["a leftover spinner class", `<main><i class="spinner"></i>Text</main>`],
      ["a finished progress bar", `<main>Text<progress value="1"></progress></main>`],
      ["a dialog alone", `<div role="dialog">Log in <input></div>`],
    ] as const) {
      await page.setContent(`<nav><a href="#x">Menu</a></nav>${html}`);
      const started = performance.now();
      await wait.wait(page, { signal: new AbortController().signal, timeoutMs: 5000 });
      expect(performance.now() - started, name).toBeLessThan(90);
    }
  }, 30_000);

  it("is given up after 3 s, and after two waits in vain never waited for again", async () => {
    const wait = new ContentWait();
    const page = await open("how=skeleton&never=1");
    expect(await click(page, "Prices", wait)).toBeGreaterThan(2_900);
    expect(await click(page, "Team", wait)).toBeLessThan(4_000);
    expect(await click(page, "Prices", wait)).toBeLessThan(1_000);
  }, 30_000);

  it("takes a few milliseconds to find out on a large page", async () => {
    const page = await h.newPage();
    const row = "<tr><td><a href='#r'>Article</a></td><td>In stock</td><td>12 pieces</td></tr>";
    await page.setContent(`<main><table>${row.repeat(2_000)}</table></main>`);
    const wait = new ContentWait();
    const took: number[] = [];
    for (let i = 0; i < 9; i++) {
      const started = performance.now();
      await wait.remember(page);
      const remembered = performance.now();
      await wait.wait(page, { signal: new AbortController().signal, timeoutMs: 5000 });
      took.push(remembered - started, performance.now() - remembered);
    }
    const median = (part: number) =>
      took.filter((_, i) => i % 2 === part).sort((a, b) => a - b)[4] ?? 0;
    process.stdout.write(
      `content signs, 14000 elements: remember ${median(0).toFixed(1)} ms, look ${median(1).toFixed(1)} ms\n`,
    );
    expect(median(1)).toBeLessThan(60);
  }, 30_000);
});
