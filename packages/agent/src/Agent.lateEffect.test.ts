import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import { ContentWait } from "./ContentWait.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { runScripted } from "./testing/scriptAnswers.js";
import type { Turn, Wanted } from "./testing/scriptedPlan.js";
import { throwingDeps } from "./testing/throwingDeps.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const RESULT = "There are 12 pieces";
const click = (target: string): Wanted => ({ kind: "click", target });
const DONE: Turn = { proof: [{ part: "get the stock", shownBy: RESULT }] };
const signal = new AbortController().signal;

async function open(query: string, slowMs = 2_500): Promise<Page> {
  const page = await h.newPage();
  const after = (ms: number) => async (route: Parameters<Parameters<Page["route"]>[1]>[0]) => {
    await sleep(ms);
    await route.fulfill({ body: "ok" }).catch(() => undefined);
  };
  await page.route("**/slow", after(slowMs));
  await page.route("**/poll*", after(5));
  await page.route("**/longpoll", after(1_500));
  await page.route("**/hangs*", after(60_000));
  await page.route("**/stream", () => undefined);
  await page.goto(`${h.server.baseUrl}/late-effect.html?${query}`);
  return page;
}

const run = (page: Page, plans: Turn[], store?: SqliteGraphStore) =>
  runScripted({
    page,
    plans,
    answers: [],
    task: "get the stock",
    ...(store && { deps: { store } }),
  });

describe("a step whose effect comes later", () => {
  for (const how of ["spinner", "quiet", "saving", "replaced"]) {
    it(`is judged once it is there, and replayed without a model (${how})`, async () => {
      const store = new SqliteGraphStore(":memory:");
      const { result, planner } = await run(
        await open(`how=${how}`),
        [[click("Get the stock")], DONE],
        store,
      );
      expect(result).toMatchObject({ success: true, steps: 1, llmCalls: 2 });
      expect(planner.requests[1]?.page.text).toContain(RESULT);
      expect(planner.requests[1]?.history).toMatchObject([{ outcome: "state changed" }]);
      const replay = new Agent(await open(`how=${how}`), {}, { ...throwingDeps(), store });
      expect(await replay.run("get the stock")).toMatchObject({ success: true, llmCalls: 0 });
      store.close();
    }, 40_000);
  }

  it("says that the page is still at work, and does not refuse the control afterwards", async () => {
    const page = await open("how=spinner&ms=never");
    const again = click("Get the stock");
    const { planner } = await run(page, [[again], [click("Nothing"), again], DONE]);
    expect(planner.requests[1]?.history).toMatchObject([
      { outcome: "no visible change", why: "the page is still at work on it" },
    ]);
    const { history = [] } = planner.requests.at(-1) ?? {};
    expect(history.map((e) => e.why)).not.toContain("had no effect on this page before");
  }, 60_000);
});

describe("a page that is never idle", () => {
  const lookAfterClick = async (page: Page, script = "") => {
    const wait = new ContentWait();
    wait.start(page);
    // As long as a model call takes: long enough to see what the page asks for on its own.
    await sleep(1_700);
    await wait.remember(page);
    await page.evaluate(`document.getElementById("other").click();${script}`);
    await sleep(100);
    const started = performance.now();
    const work = await wait.work(page, signal);
    const answer = await wait.answer(signal);
    wait.stop();
    return { ms: performance.now() - started, work, answer };
  };

  for (const noise of ["poll", "longpoll", "stream"]) {
    it(`does not hold up a step without effect (${noise})`, async () => {
      const { ms, work, answer } = await lookAfterClick(await open(`noise=${noise}`));
      expect({ work, answer }).toMatchObject({
        work: { busy: false, waited: false },
        answer: "none",
      });
      expect(ms).toBeLessThan(200);
    }, 30_000);
  }

  it("does not wait for beacons, and only once for a request without an answer", async () => {
    const page = await open("");
    const beacon = await lookAfterClick(page, `navigator.sendBeacon("/hangs", "x")`);
    expect(beacon.answer).toBe("none");
    const wait = new ContentWait();
    wait.start(page);
    const answers: string[] = [];
    const started = performance.now();
    for (let i = 0; i < 3; i++) {
      await wait.remember(page);
      await page.evaluate(`void fetch("/hangs?" + ${i})`);
      await sleep(100);
      await wait.work(page, signal);
      answers.push(await wait.answer(signal));
    }
    expect(answers).toEqual(["late", "none", "none"]);
    expect(performance.now() - started).toBeLessThan(11_000);
  }, 30_000);
});

describe("words that are no sign of work", () => {
  const cases: [string, string][] = [
    ["a new select", `<select><option disabled selected>Choose a country...</option></select>`],
    ["a new button that cannot be used yet", `<div><button disabled>Select a date…</button></div>`],
    ["a menu", `<div role="menu"><button role="menuitem">Save as…</button></div>`],
    ["a teaser", `<p>The market opens again on Sunday and…</p>`],
    ["a link", `<a href="#x">Loading ramps</a>`],
    ["a progress bar that has a value", `<div role="progressbar" aria-valuenow="20">20%</div>`],
  ];
  for (const [name, html] of cases) {
    it(name, async () => {
      const page = await open("");
      const wait = new ContentWait();
      await wait.remember(page);
      await page.evaluate((added) => {
        // @ts-expect-error -- runs in the page, this package has no DOM types
        document.querySelector("main").insertAdjacentHTML("beforeend", added);
      }, html);
      expect(await wait.work(page, signal)).toEqual({ waited: false, busy: false });
    });
  }
});
