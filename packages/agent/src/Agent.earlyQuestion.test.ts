import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Planner, PlanRequest, PlanStep } from "@desirepath/core";
import { Agent } from "./Agent.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { nameGrounder, scriptedPlanner, type Turn, type Wanted } from "./testing/scriptedPlan.js";
import { throwingDeps } from "./testing/throwingDeps.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const PICTURE_MS = 900;
const THINKING_MS = 500;
const click = (target: string): Wanted => ({ kind: "click", target });

type Setting = { pictureMs?: number; failsAhead?: boolean; isDone?: () => Promise<boolean> };

/** Answers after a while, and knows which questions were put ahead. */
function thinking(turns: Turn[], { failsAhead }: Setting) {
  const scripted = scriptedPlanner(turns);
  const asked: { early: boolean; text: string }[] = [];
  const answer = async (req: PlanRequest, early: boolean) => {
    asked.push({ early, text: req.page.text });
    const plan = await scripted.plan(req, new AbortController().signal);
    await sleep(THINKING_MS);
    return plan;
  };
  const words = ({ page, candidates, history }: PlanRequest) =>
    JSON.stringify([page.text, candidates.map((c) => c.name), history]);
  const planner: Planner = {
    plan: (req) => answer(req, false),
    ahead: (req) => {
      const plan = failsAhead ? Promise.reject(new Error("no answer")) : answer(req, true);
      plan.catch(() => undefined);
      return (later) => {
        if (words(later) !== words(req)) return undefined;
        const idOf = (name: string) => later.candidates.find((c) => c.name === name)?.id ?? null;
        const onPage = (step: PlanStep) => ({ ...step, candidateId: idOf(step.target) });
        return plan.then((made) => ({ ...made, steps: made.steps.map(onPage) }));
      };
    },
  };
  return { planner, early: () => asked.map((question) => question.early), asked };
}

async function visit(turns: Turn[], setting: Setting = {}) {
  const { pictureMs = PICTURE_MS, isDone } = setting;
  const page = await h.newPage();
  await page.route("**/harbour.png", async (route) => {
    await sleep(pictureMs);
    await route.fulfill({ status: 404, body: "" }).catch(() => undefined);
  });
  await page.goto(`${h.server.baseUrl}/harbour-start.html`);
  const { planner, early, asked } = thinking(turns, setting);
  const deps = { ...throwingDeps(), planner, grounder: nameGrounder(), isDone };
  let wholeAt = 0;
  let leftAt = 0;
  page.on(
    "load",
    () => (wholeAt = page.url().includes("harbour.html") ? performance.now() : wholeAt),
  );
  page.on("request", (request) => {
    if (request.isNavigationRequest()) leftAt = performance.now();
  });
  const agent = new Agent(page, { dbPath: ":memory:" }, deps);
  const { success } = await agent.run("Open the timetable of the harbour");
  const restMs = performance.now() - wholeAt;
  const log = await page.evaluate("window.__log");
  return { success, early: early(), asked, log, idleMs: leftAt - wholeAt, restMs };
}

describe("a page that takes long to load", () => {
  it("gives the planner time to think: its link is followed as soon as the page is whole", async () => {
    const turns: Turn[] = [[click("Harbour")], [click("Way to town")], "done"];
    const { success, early, idleMs } = await visit(turns);
    expect({ success, early }).toEqual({ success: true, early: [false, true, false] });
    expect(idleMs).toBeLessThan(THINKING_MS);
  });

  it.each([
    ["a button", "Timetable"],
    ["a link that only a script gives a meaning", "Ships today"],
  ])("still gets the time it needs to finish before %s is used", async (_, name) => {
    const turns: Turn[] = [[click("Harbour")], [click(name)], "done"];
    const { success, early, log } = await visit(turns);
    expect({ success, early, log }).toEqual({
      success: true,
      early: [false, true, false],
      log: ["whole", "used"],
    });
  });

  it("still gets the time to take back what it says before the run is done", async () => {
    const { success, early, restMs } = await visit([[click("Harbour")], "done"]);
    expect({ success, early }).toEqual({ success: true, early: [false, true] });
    expect(restMs).toBeGreaterThan(700);
  });

  it("is asked about once, however often it sends the browser on", async () => {
    const turns: Turn[] = [
      [click("Old harbour")],
      [click("Timetable")],
      [click("Timetable")],
      "done",
    ];
    const { early, log } = await visit(turns);
    expect(early.filter(Boolean)).toHaveLength(1);
    expect(log).toEqual(["whole", "used"]);
  });

  it("is asked about again when it changed meanwhile, and the next one is waited for", async () => {
    const turns: Turn[] = [
      [click("Harbour news")],
      [click("Timetable")],
      [{ kind: "back", target: "Harbour" }],
      [click("Harbour")],
      [click("Timetable")],
      "done",
    ];
    const { early, asked, log } = await visit(turns);
    expect(early.slice(0, 5)).toEqual([false, true, false, false, false]);
    expect(asked[2]?.text).toContain("Berth 4 is closed today.");
    expect(log).toEqual(["whole", "used"]);
  });

  it("is asked about once it is whole when the early answer does not come", async () => {
    const turns: Turn[] = [[click("Harbour")], [click("Timetable")], "done"];
    const { success, early } = await visit(turns, { failsAhead: true });
    expect({ success, early }).toEqual({ success: true, early: [false, false, false] });
  });

  it("is not asked about ahead when the caller tells whether the task is done", async () => {
    let looks = 0;
    const isDone = async () => ++looks > 2;
    const { early } = await visit([[click("Harbour")], [click("Timetable")]], { isDone });
    expect(early).toEqual([false, false]);
  });

  it.each<[string, Turn[], number]>([
    ["is whole soon after all", [[click("Harbour")], [click("Timetable")], "done"], 0],
    [
      "is followed by a step that is planned already",
      [[click("Harbour"), click("Way to town")], "done"],
      PICTURE_MS,
    ],
    [
      "is the last one of the task",
      [{ complete: [click("Harbour")] }, [click("Timetable")], "done"],
      PICTURE_MS,
    ],
  ])("is not asked about ahead when it %s", async (_, turns, pictureMs) => {
    const { success, early } = await visit(turns, { pictureMs });
    expect(success).toBe(true);
    expect(early).not.toContain(true);
  });
});
