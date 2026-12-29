import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import { type Harness, scriptedDeps, startHarness } from "./testing/harness.js";
import { throwingDeps } from "./testing/throwingDeps.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const LOGIN_V2 = new URL("../../../fixtures/pages/login-v2.html", import.meta.url).pathname;
const config = { variables: { email: "me@example.com", password: "hunter2" } };
const LOGIN = [
  { role: "textbox", name: "Email" },
  { role: "textbox", name: "Password" },
  { role: "button", name: "Sign in" },
];

async function open(path: string): Promise<Page> {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/${path}`);
  return page;
}

async function timed<T>(work: Promise<T>): Promise<{ result: T; ms: number }> {
  const started = performance.now();
  const result = await work;
  return { result, ms: performance.now() - started };
}

describe("Agent replay (rung 1)", () => {
  it("replays a learned login with zero LLM calls", async () => {
    const store = new SqliteGraphStore(":memory:");
    const first = await timed(
      new Agent(await open("login.html"), config, {
        ...scriptedDeps(LOGIN, "Log out"),
        store,
      }).run("log in"),
    );
    expect(first.result.success).toBe(true);
    expect(first.result.llmCalls).toBeGreaterThan(0);
    const before = await store.outgoing(first.result.transitions[0]?.from ?? fail());

    const fake = throwingDeps();
    const second = await timed(
      new Agent(await open("login.html"), config, { ...fake, store }).run("Please sign in"),
    );
    expect(second.result).toMatchObject({ success: true, steps: 3, llmCalls: 0 });
    expect(second.result.transitions.map((t) => t.decidedBy)).toEqual(["graph", "graph", "graph"]);
    expect(fake.calls()).toBe(0);
    // The replayed route fills both fields (from variables) before it clicks Sign in.
    expect(
      second.result.transitions.map((t) => [
        t.action.kind,
        "value" in t.action ? t.action.value : undefined,
      ]),
    ).toEqual([
      ["fill", "%email%"],
      ["fill", "%password%"],
      ["click", undefined],
    ]);
    const after = await store.outgoing(first.result.transitions[0]?.from ?? fail());
    expect(after[0]?.stats.hits).toBe((before[0]?.stats.hits ?? 0) + 1);
    expect(
      JSON.stringify(await store.outgoing(first.result.transitions[2]?.from ?? fail())),
    ).not.toContain("hunter2");
    // eslint-disable-next-line no-console
    console.log(
      `per-step latency: LLM run ${Math.round(first.ms / 3)}ms, replay ${Math.round(second.ms / 3)}ms`,
    );
    store.close();
  });

  it("replay() fails with a reason when no route is known", async () => {
    const agent = new Agent(
      await open("login.html"),
      { ...config, dbPath: ":memory:" },
      throwingDeps(),
    );
    const result = await agent.replay("log in");
    expect(result).toMatchObject({ success: false, steps: 0, llmCalls: 0 });
    expect(result.reason).toContain("no replay");
    agent.close();
  });

  it("replays the cookie-modal login with zero LLM calls", async () => {
    const store = new SqliteGraphStore(":memory:");
    const deps = scriptedDeps([{ role: "button", name: "Accept all" }, ...LOGIN], "Log out");
    const first = await new Agent(await open("login-modal.html"), config, { ...deps, store }).run(
      "log in",
    );
    expect(first.success).toBe(true);
    const fake = throwingDeps();
    const second = await new Agent(await open("login-modal.html"), config, { ...fake, store }).run(
      "log in",
    );
    expect(second).toMatchObject({ success: true, steps: 4, llmCalls: 0 });
    expect(fake.calls()).toBe(0);
    store.close();
  });

  it("falls back to the LLM on a changed page without misclicking", async () => {
    const store = new SqliteGraphStore(":memory:");
    const first = await new Agent(await open("login.html"), config, {
      ...scriptedDeps(LOGIN, "Log out"),
      store,
    }).run("log in");
    const loginState = first.transitions[2]?.from ?? fail();

    const page = await h.newPage();
    await page.route("**/login.html", (route) =>
      route.fulfill({ path: LOGIN_V2, contentType: "text/html" }),
    );
    await page.goto(`${h.server.baseUrl}/login.html`);
    const deps = scriptedDeps([{ role: "button", name: "Continue" }], "Log out");
    const second = await new Agent(page, config, { ...deps, store }).run("log in");
    expect(second.success).toBe(true);
    expect(first.metrics.repeat.notKept).toBeUndefined();
    expect(second.metrics.repeat.stopped).toMatch(/^no known route/);
    expect(second.transitions.map((t) => t.decidedBy)).toEqual(["graph", "graph", "graph", "llm"]);
    const clicks = await page.evaluate<string[]>("window.__clicks");
    expect(clicks).toEqual(["Sign in", "Continue"]);
    const signIn = (await store.outgoing(loginState)).find((t) => t.action.kind === "click");
    expect(signIn?.stats.failures).toBe(1);
    store.close();
  });
});

function fail(): never {
  throw new Error("missing transition");
}
