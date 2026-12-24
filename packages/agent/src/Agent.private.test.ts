import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { toGoal } from "@desirepath/core";
import { MemoryDecisionRecorder } from "@desirepath/decision";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import type { AgentDeps } from "./AgentDeps.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { PRIVATE, leaksIn, wiredDeps } from "./testing/privateSetup.js";
import { type Answers, type Sent, recordedWire } from "./testing/recordedWire.js";
import { throwingDeps } from "./testing/throwingDeps.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

type Area = { x: number; y: number; width: number; height: number };

/** Where the page shows a value right now, frames and open shadow roots included. */
async function privateAreas(page: Page): Promise<Area[]> {
  const found = await Promise.all(
    page.frames().map(async (frame) => {
      const all = await frame.locator("[data-private]").all();
      return Promise.all(all.map((l) => l.boundingBox()));
    }),
  );
  return found.flat().filter((b): b is Area => b !== null && b.width > 0);
}

/** Per area, without the edge a mark is drawn on: the share of its pixels that is not black. */
async function visibleShare(png: string, areas: Area[]): Promise<number[]> {
  const viewer = await h.newPage();
  const script = `(async () => {
    const img = new Image();
    img.src = "data:image/png;base64,${png}";
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width; c.height = img.height;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    return ${JSON.stringify(areas)}.map((a) => {
      const d = g.getImageData(a.x + 3, a.y + 3, a.width - 6, a.height - 6).data;
      let lit = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 0) lit++;
      return lit / (d.length / 4);
    });
  })()`;
  const shares = (await viewer.evaluate(script)) as number[];
  await viewer.context().close();
  return shares;
}

/** The page writes the name in capitals; the proof is compared, stored and replayed masked. */
const SAVED = "done | Save the profile | Signed in as %firstName%";
const PLANS = [
  "fill | First name | $firstName\nfill | Email | $email\nfill | Password | $password\nfill | Card | %card%\nclick | Keep profile",
  "click | %firstName%'s list\nclick | the wishes overview",
  "click | Paint the fence",
  "click | Paint the fence",
  `${SAVED}
done | open his list | %firstName%'s list
done | paint the fence | The cave is open.`,
];
const ANSWERS: Answers = {
  plan: (_text, call) => PLANS[Math.min(call, PLANS.length - 1)],
  rank: (text) => (text.includes("wishes overview") ? "Things I want" : "nothing"),
  parts: () => "Signed in as",
  script: () => "stuck | not in the page",
  decide: (text) => {
    const nick = /- (\S+) \| textbox \| \\"Nickname\\" \| actions: fill(?! \| filled)/.exec(text);
    return { candidateId: nick?.[1] ?? null, confidence: 0.9, reason: "scripted" };
  },
  fill: () => ({ variable: null, value: "Zeb, %firstName%" }),
  vision: (text) => {
    const mark = /- mark (\d+) \| actions/.exec(text)?.[1];
    return { mark: Number(mark), confidence: 0.9, element: "a cave door", reason: "scripted" };
  },
  done: () => ({ done: false, reason: "scripted" }),
};
const TASK = `Save the profile of Zebulon (${PRIVATE.email}), open his list and paint the fence`;

async function start(options: { ocr: boolean }) {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/private.html`);
  const shares: number[][] = [];
  const look = async (sent: Sent): Promise<void> => {
    const areas = await privateAreas(page);
    for (const png of sent.pictures) shares.push(await visibleShare(png, areas));
  };
  const wire = recordedWire(ANSWERS, look);
  const logs: string[] = [];
  const logger = { warn: (...all: unknown[]) => void logs.push(JSON.stringify(all)) };
  const dir = await mkdtemp(join(tmpdir(), "desirepath-private-"));
  const recorder = new MemoryDecisionRecorder();
  const deps = {
    ...wiredDeps(page, wire.fetch, { logger, ocr: options.ocr }),
    decisionRecorder: recorder,
  };
  const config = {
    variables: PRIVATE,
    dbPath: join(dir, "graph.db"),
    datasetDir: dir,
    runId: "pictures",
    collectVisionData: true,
  };
  return { page, wire, shares, logs, dir, recorder, deps, config };
}

describe("the values of the variables", () => {
  it("stay out of every request, log, record, result and the graph, on all rungs", async () => {
    const t = await start({ ocr: true });
    const agent = new Agent(t.page, t.config, t.deps);
    const result = await agent.run(TASK);
    agent.close();

    // The run really went through everything, and masked names were still found.
    expect(result.reason).toBe("goal reached");
    expect(await t.page.locator("#card").inputValue()).toBe(PRIVATE.card);
    expect(await t.page.locator("#nick").inputValue()).toBe("Zeb, Zebulon");
    expect(await t.page.locator("#wished").innerText()).toBe("Nothing yet.");
    expect(await t.page.locator("#listed").innerText()).toBe("The cave is open.");
    const kinds = new Set(t.wire.sent.map((s) => s.kind));
    expect([...kinds].sort()).toEqual([
      "decide",
      "fill",
      "parts",
      "plan",
      "rank",
      "script",
      "vision",
    ]);

    for (const sent of t.wire.sent)
      expect([sent.kind, leaksIn(sent.text)]).toEqual([sent.kind, []]);
    expect(t.wire.sent.some((s) => s.text.includes("%firstName%'s list"))).toBe(true);
    expect(t.shares.length).toBeGreaterThan(0);
    for (const share of t.shares.flat()) expect(share).toBe(0);

    expect(t.logs.length).toBeGreaterThan(0);
    expect(leaksIn(t.logs.join())).toEqual([]);
    expect(leaksIn(JSON.stringify(result))).toEqual([]);
    expect(t.recorder.records.length).toBeGreaterThan(0);
    expect(leaksIn(JSON.stringify(t.recorder.records))).toEqual([]);
    for (const file of (await readdir(t.dir)).filter((f) => f.startsWith("graph.db"))) {
      expect(leaksIn(await readFile(join(t.dir, file), "utf8"))).toEqual([]);
    }
  }, 60_000);

  it("stay out of the stored pictures", async () => {
    const t = await start({ ocr: false });
    const agent = new Agent(t.page, { ...t.config, maxSteps: 5 }, t.deps);
    await agent.run(TASK);
    agent.close();
    const files = (await readdir(join(t.dir, "pictures"))).filter((f) => f.endsWith(".png"));
    const last = await readFile(join(t.dir, "pictures", files.sort().at(-1) ?? ""), "base64");
    const drawing = await t.page.locator("canvas").boundingBox();
    const areas = [...(await privateAreas(t.page)), ...(drawing ? [drawing] : [])];
    expect(areas.length).toBeGreaterThan(8);
    for (const share of await visibleShare(last, areas)) expect(share).toBe(0);
  }, 60_000);

  it("stay out of the step cascade and the goal check of a run without a planner", async () => {
    const t = await start({ ocr: true });
    const deps = { ...t.deps, planner: undefined };
    await t.page.locator("#first").fill(PRIVATE.firstName);
    await t.page.locator("#email").fill(PRIVATE.email);
    await t.page.locator("#password").fill(PRIVATE.password);
    await t.page.locator("#card").fill(PRIVATE.card);
    await t.page.locator("#save").click();
    const agent = new Agent(t.page, { ...t.config, maxSteps: 3 }, deps);
    const result = await agent.run(TASK);
    agent.close();
    const kinds = new Set(t.wire.sent.map((s) => s.kind));
    expect([...kinds].sort()).toEqual(["decide", "done", "fill", "rank", "vision"]);
    for (const sent of t.wire.sent)
      expect([sent.kind, leaksIn(sent.text)]).toEqual([sent.kind, []]);
    for (const share of t.shares.flat()) expect(share).toBe(0);
    expect(leaksIn(JSON.stringify([result, t.logs, t.recorder.records]))).toEqual([]);
  }, 60_000);

  it("would be noticed in a request that went around the filter", async () => {
    const t = await start({ ocr: true });
    await t.deps.planner?.plan(
      {
        task: "x",
        page: {
          url: "http://x/?q=zebulon.quark%2Bx%40example.com",
          title: "",
          text: "",
          digest: "",
        },
        candidates: [],
        variableNames: [],
        history: [],
      },
      new AbortController().signal,
    );
    await expect(t.wire.fetch("http://x", { body: "{}" })).rejects.toThrow("unknown kind");
    expect(t.wire.sent.map((s) => leaksIn(s.text))).toEqual([["firstName", "email"]]);
  });

  it("do not get out in an unexpected error, nor through a step that fails", async () => {
    const page = await h.newPage();
    const logs: string[] = [];
    const logger = { warn: (...all: unknown[]) => void logs.push(JSON.stringify(all)) };
    const perceiver = {
      perceive: async () => Promise.reject(new Error(`no option "${PRIVATE.password}"`)),
    };
    const deps = { ...throwingDeps(), perceiver, logger };
    const agent = new Agent(page, { variables: PRIVATE, dbPath: ":memory:" }, deps);
    const error = await agent.run("log in").catch((e: unknown) => e);
    agent.close();
    expect(String(error)).toContain('no option "%password%"');
    expect(leaksIn(error instanceof Error ? (error.stack ?? "") : "")).toEqual([]);
    expect(leaksIn(logs.join())).toEqual([]);
  });
});

describe("a route learned with masked names", () => {
  it("is replayed without a model, also where a control is named after a value", async () => {
    const store = new SqliteGraphStore(":memory:");
    const t = await start({ ocr: true });
    const run = async (page: Page, deps: AgentDeps) =>
      new Agent(page, { variables: PRIVATE }, { ...deps, store }).run("Open the list");
    const plans = [
      `${PLANS[0]}\nclick | %firstName%'s list`,
      `${SAVED}\ndone | Open the list | Three entries.`,
    ];
    const wire = recordedWire({ ...ANSWERS, plan: (_t, call) => plans[call] }, async () => {});
    const noLog = { warn: () => undefined };
    const first = await run(t.page, wiredDeps(t.page, wire.fetch, { logger: noLog, ocr: true }));
    expect(first).toMatchObject({ success: true, steps: 6 });
    const [route] = store.loadGraph().goalRoutes(toGoal("open list"));
    expect(route?.evidence.join()).toContain("%firstName%");
    const last = first.transitions.at(-1);
    expect(last?.action).toMatchObject({ target: { name: "%firstName%'s list" } });

    const again = await h.newPage();
    await again.goto(`${h.server.baseUrl}/private.html`);
    const models = throwingDeps();
    const second = await run(again, models);
    expect(second).toMatchObject({ success: true, steps: 6, llmCalls: 0 });
    expect(models.calls()).toBe(0);
    expect(await again.locator("#listed").innerText()).toBe("Three entries.");
    expect(store.loadGraph().goalRoutes(toGoal("open list"))).toHaveLength(1);
    store.close();
  }, 60_000);
});
