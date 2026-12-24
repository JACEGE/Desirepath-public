import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Planner, PlanResult } from "@desirepath/core";
import type { DefaultDeps } from "@desirepath/agent";
import { afterAll, beforeAll, expect, it } from "vitest";
import { UsageMeter } from "../meter/UsageMeter.js";
import { runOne, type Shared } from "../runOne.js";
import { RunRecordSchema } from "../store/record.js";
import { pass, type Task } from "../tasks/types.js";

const PLAN_MS = 250;
const SERVER_MS = 60;
const PAGES: Record<string, string> = {
  "/": `<h1>Start</h1><a href="/go">Shop</a> <a href="#about">About</a><p id="say"></p>
    <script>onhashchange = () => { say.textContent = "All about us"; };</script>`,
  "/shop": `<h1>Shop</h1><ul><li><a href="/item">Blue Mug</a></li></ul>
    <iframe title="Advert" src="/advert"></iframe>`,
  "/item": `<h1>Blue Mug</h1><div id="buy"></div><p id="cart"></p>
    <form action="/found"><label>Search <input name="q" /></label><button>Find</button></form>
    <script>
      buy.innerHTML = "<button>Add to cart</button>";
      buy.onclick = () => { cart.textContent = "In your cart"; };
    </script>`,
  "/found": `<h1>Found nothing</h1><a href="/">Home</a>`,
};

let server: Server;
let base = "";
let stateDir = "";
beforeAll(async () => {
  server = createServer((req, res) => {
    const { pathname } = new URL(req.url ?? "/", "http://x");
    const send = () =>
      pathname === "/go"
        ? res.writeHead(302, { location: "/shop" }).end()
        : res.writeHead(200, { "content-type": "text/html" }).end(PAGES[pathname] ?? "");
    setTimeout(send, SERVER_MS);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  stateDir = mkdtempSync(join(tmpdir(), "ahead-"));
});
afterAll(() => {
  server.close();
  rmSync(stateDir, { recursive: true, force: true });
});

const click = (target: string) => ({ kind: "click", target }) as const;
const TURNS = [
  [click("Shop"), click("Not on that page")],
  [click("Blue Mug")],
  [click("Add to cart")],
  [{ kind: "fill", target: "Search", text: "mug" } as const, click("Find")],
  [click("Home")],
  [click("About")],
];

function planner(): Planner {
  let turn = 0;
  return {
    plan: async ({ candidates, task }): Promise<PlanResult> => {
      await new Promise((resolve) => setTimeout(resolve, PLAN_MS));
      const wanted = TURNS[turn++];
      if (!wanted) {
        const proof = [{ part: task, shownBy: "All about us" }];
        return Object.assign({ done: true, steps: [], reason: "" }, { proof });
      }
      const idOf = (name: string) => candidates.find((c) => c.name === name)?.id ?? null;
      const steps = wanted.map((step) => ({ ...step, candidateId: idOf(step.target) }));
      return { done: false, steps, reason: "" };
    },
  };
}

const grounder = {
  ground: async ({ step }: { step: { candidateId: string | null } }) =>
    step.candidateId === null
      ? null
      : { candidateId: step.candidateId, confidence: 1, decidedBy: "llm" as const },
};

const task = {
  id: "ahead",
  title: "Reading ahead",
  site: "local",
  startUrl: () => base,
  goal: "read about us",
  variables: {},
  allow: /find/i,
  check: async () => pass("seen"),
} as unknown as Task;

it("tells for every later plan how the run got there and what the plain page held", async () => {
  const deps = { planner: planner(), grounder, rungs: [] } as unknown as DefaultDeps["deps"];
  const shared = {
    meter: new UsageMeter(),
    fetchHook: { settle: async () => undefined },
    desirepath: { defaults: { deps } as DefaultDeps, warnings: [] },
    cdpPort: 9_600 + (process.pid % 300),
  } as unknown as Shared;
  const record = await runOne({ task, system: "desirepath", rep: 1, run: 1, stateDir }, shared);
  expect(record).toMatchObject({ claimedDone: true });
  const { ahead = [] } = RunRecordSchema.parse(JSON.parse(JSON.stringify(record)));
  expect(ahead.map(({ way, asks }) => `${way} ${asks}`)).toEqual([
    "link steps",
    "link steps",
    "same steps",
    "other steps",
    "known steps",
    "script verdict",
  ]);
  const [shop, item, ...others] = ahead;
  expect(shop?.html).toMatchObject({ needed: 1, held: 1, hasFirst: true, wordsShown: 1 });
  expect(item?.html).toMatchObject({ needed: 1, held: 0, hasFirst: false });
  expect(shop?.html?.fetchMs).toBeGreaterThan(2 * SERVER_MS - 10);
  expect(shop?.seenMs).toBeLessThan(shop?.toldMs ?? 0);
  expect(shop?.planMs).toBeGreaterThanOrEqual(PLAN_MS - 1);
  expect(others.map((call) => call.html)).toEqual([undefined, undefined, undefined, undefined]);
  for (const { seenMs, toldMs, askedMs } of ahead) {
    expect(seenMs).toBeLessThanOrEqual(askedMs);
    expect(toldMs).toBeLessThanOrEqual(askedMs);
  }
}, 60_000);
