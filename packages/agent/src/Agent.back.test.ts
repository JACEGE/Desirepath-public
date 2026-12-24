import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { Executor } from "./Executor.js";
import { StartPage } from "./StartPage.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { runScripted } from "./testing/scriptAnswers.js";
import type { Wanted } from "./testing/scriptedPlan.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

async function open(query = ""): Promise<Page> {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/form-steps.html${query}`);
  return page;
}
const heading = (page: Page) => page.locator("h1").innerText();
const next: Wanted = { kind: "click", target: "Weiter" };
const back: Wanted = { kind: "back", target: "Rad" };

describe("the browser's back button", () => {
  it("never leaves the page the run started on, and says what to use instead", async () => {
    const page = await open();
    const { result, planner } = await runScripted({
      page,
      plans: [
        [next, next],
        [back, { kind: "click", target: "Rad B" }],
        [{ kind: "click", target: "Zurück" }],
        "done",
      ],
      answers: [],
    });
    expect(result).toMatchObject({ success: true, steps: 3, llmCalls: 4 });
    expect(page.url()).toContain("form-steps.html");
    expect(await heading(page)).toBe("Rad");
    const after = planner.requests[2];
    expect(after?.page.text).toContain("Angaben");
    expect(after?.careful).toBe(false);
    expect(after?.history.at(-1)).toMatchObject({
      outcome: "failed",
      why: "there is no earlier page in the browser, this run began on <page>Rad mieten</page>; use a control of this page, such as <page>Zurück, Weiter</page>",
    });
  }, 30_000);

  it("goes to the step before in a form that adds a history entry per step", async () => {
    const page = await open("?push=1");
    const plans = [[next, next], [back], "done"] as const;
    const { result } = await runScripted({ page, plans, answers: [] });
    expect(result).toMatchObject({ success: true, steps: 3 });
    expect(await heading(page)).toBe("Rad");
  }, 30_000);

  it("is refused once the run has come back to its start", async () => {
    const page = await open("?push=1");
    const { result, planner } = await runScripted({
      page,
      plans: [[next, back, back], "done"],
      answers: [],
    });
    expect(result).toMatchObject({ success: true, steps: 2 });
    expect(await heading(page)).toBe("Abholort");
    const outcomes = planner.requests.at(-1)?.history.map((e) => e.outcome);
    expect(outcomes).toEqual(["state changed", "state changed", "failed"]);
  }, 30_000);

  it("is refused to a replayed step, too", async () => {
    const page = await open();
    const start = new StartPage(page);
    await start.remember();
    const executor = new Executor(page, undefined, start);
    const limits = { signal: new AbortController().signal, timeoutMs: 2000 };
    expect(await executor.execute({ kind: "back" }, limits)).toMatchObject({ ok: false });
    await page.goto(`${h.server.baseUrl}/form.html`);
    expect(await executor.execute({ kind: "back" }, limits)).toMatchObject({ ok: true });
    expect(await heading(page)).toBe("Abholort");
  }, 30_000);
});
