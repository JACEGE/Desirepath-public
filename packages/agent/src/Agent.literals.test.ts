import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { silentLogger } from "@desirepath/decision";
import { RuleBasedGoalNormalizer, SqliteGraphStore, goalRoute } from "@desirepath/memory";
import { DomPerceiver } from "@desirepath/perception";
import { Agent } from "./Agent.js";
import { Executor } from "./Executor.js";
import { StateObserver } from "./StateObserver.js";
import { StepActor } from "./StepActor.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { throwingDeps } from "./testing/throwingDeps.js";
import { toTransition } from "./toTransition.js";
import { TraceRecorder } from "./TraceRecorder.js";
import { Privacy } from "./privacy/Privacy.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const TASK = 'add "buy milk", "walk the dog" and "buy eggs" to the list';
const ITEMS = ["buy milk", "walk the dog", "buy eggs"];

async function open(path: string): Promise<Page> {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/${path}`);
  return page;
}

/** Records what a run that types each item and presses Enter would teach the graph. */
async function learn(page: Page, store: SqliteGraphStore): Promise<string[]> {
  const goal = new RuleBasedGoalNormalizer().normalizeSync(TASK);
  const observer = new StateObserver(page, new DomPerceiver());
  const actor = new StepActor({
    page,
    executor: new Executor(page),
    timeouts: { actionMs: 5000, settleMs: 5000 },
    logger: silentLogger,
  });
  const trace = new TraceRecorder({
    store: new Privacy({}, undefined).store(store),
    logger: silentLogger,
  });
  const signal = new AbortController().signal;
  let from = await observer.observe(signal);
  for (const literal of ITEMS) {
    for (const kind of ["fill", "press"] as const) {
      const field = from.candidates.find((c) => c.role === "textbox" && c.name === "Todo");
      if (!field) throw new Error("no field");
      const { role, name, locator } = field;
      const action = { kind, target: { role, name, locator } };
      const exec = kind === "fill" ? { kind, locator, value: literal } : { kind, locator };
      const outcome = await actor.act({ exec, role }, signal);
      if (!outcome.ok) throw new Error(outcome.error);
      const to = await observer.observe(signal);
      const resolved = {
        action: kind === "fill" ? { ...action, literal } : action,
        exec,
        usedLlm: false,
      };
      await trace.record(toTransition({ goal, from, to, resolved, outcome, decidedBy: "llm" }));
      from = to;
    }
  }
  const route = goalRoute(trace.transitions, { evidence: [], urlOf: () => undefined });
  if (!route) throw new Error("nothing learned");
  await store.recordGoalRoute(goal, route);
  return route.steps;
}

describe("literals quoted from the goal", () => {
  for (const [label, path] of [
    ["the page stays in one state", "todo-plain.html"],
    ["every item adds controls", "todo.html"],
  ] as const) {
    it(`replays three todos in order when ${label}`, async () => {
      const store = new SqliteGraphStore(":memory:");
      const route = await learn(await open(path), store);
      expect(route).toHaveLength(6);

      const page = await open(path);
      const fake = throwingDeps();
      const result = await new Agent(page, {}, { ...fake, store }).run(TASK);
      expect(result).toMatchObject({ success: true, steps: 6, llmCalls: 0 });
      expect((await page.locator("li").allInnerTexts()).map((t) => t.trim())).toEqual(ITEMS);
      store.close();
    });
  }
});
