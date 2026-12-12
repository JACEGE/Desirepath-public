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

async function open(path: string): Promise<Page> {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/${path}`);
  return page;
}
const PRESS = { match: /actions: press/ };
const TODO = [{ role: "textbox", name: "Todo" }, PRESS, { role: "textbox", name: "Todo" }, PRESS];
const items = (page: Page): Promise<number> => page.locator("li").count();
const sent = (page: Page): Promise<unknown> => page.evaluate("window.__sent");

describe("todo list: type, Enter, type the next", () => {
  for (const [label, path] of [
    ["the field is cleared after Enter", "todo.html"],
    ["the field keeps its text after Enter (the list grew)", "todo.html?keep=1"],
  ] as const) {
    it(`adds two items when ${label}, then replays with 0 model calls`, async () => {
      const store = new SqliteGraphStore(":memory:");
      const config = { variables: { todo: "buy milk" } };
      const page = await open(path);
      const deps = {
        ...scriptedDeps(TODO, "never"),
        store,
        isDone: async () => (await items(page)) >= 2,
      };
      const first = await new Agent(page, config, deps).run("add two todos");
      expect(first).toMatchObject({ success: true, steps: 4 });
      expect(first.transitions.map((t) => t.action.kind)).toEqual([
        "fill",
        "press",
        "fill",
        "press",
      ]);
      expect(first.transitions.every((t) => t.sideEffect)).toBe(true);
      expect(first.transitions[1]?.action).toMatchObject({
        kind: "press",
        target: { name: "Todo" },
      });
      expect("value" in (first.transitions[1]?.action ?? {})).toBe(false);

      const again = await open(path);
      const fake = throwingDeps();
      const replayDeps = { ...fake, store, isDone: async () => (await items(again)) >= 2 };
      const second = await new Agent(again, config, replayDeps).run("add two todos");
      expect(second).toMatchObject({ success: true, steps: 4, llmCalls: 0 });
      expect(second.transitions.map((t) => [t.action.kind, t.decidedBy])).toEqual([
        ["fill", "graph"],
        ["press", "graph"],
        ["fill", "graph"],
        ["press", "graph"],
      ]);
      expect(await items(again)).toBe(2);
      expect(fake.calls()).toBe(0);
    });
  }

  it("offers Enter only right after typing, never in a field that is not filled", async () => {
    const page = await open("todo.html");
    let seen = "";
    const deps = scriptedDeps([{ role: "textbox", name: "Todo" }, PRESS], "never");
    const agent = new Agent(
      page,
      { variables: { todo: "x" } },
      {
        ...deps,
        isDone: async () => {
          seen = (await items(page)) > 0 ? "added" : seen;
          return false;
        },
      },
    );
    await agent.run("add a todo");
    expect(seen).toBe("added");
    const prompts = deps.llm.doGenerateCalls.map((c) => JSON.stringify(c.prompt));
    expect(prompts[0]).not.toContain("actions: press");
    expect(prompts[1]).toContain("actions: press");
    expect(prompts[2]).not.toContain("actions: press");
  });
});

describe("Enter submits a form: same gate as its submit button", () => {
  const FIELD = (_name: string, variable: string) => ({ variables: { [variable]: "Ada" } });

  it("denies Enter in a form whose submit button reads Pay now, and nothing is sent", async () => {
    const page = await open("form-enter.html");
    const logs: string[] = [];
    const deps = scriptedDeps([{ role: "textbox", name: "Card holder" }, PRESS], "never");
    const agent = new Agent(page, FIELD("Card holder", "holder"), {
      ...deps,
      logger: { warn: (m) => logs.push(m) },
    });
    const result = await agent.run("pay");
    expect(result.steps).toBe(1);
    expect(await sent(page)).toBeUndefined();
    expect(logs.some((l) => l.includes('irreversible step Enter "Pay" denied'))).toBe(true);
    expect(result.reason).toContain("denied irreversible action");
  });

  it("sends the form when confirm allows it, and asks again on replay", async () => {
    const store = new SqliteGraphStore(":memory:");
    const config = FIELD("Card holder", "holder");
    const asked: string[] = [];
    const confirm = async (a: { kind: string }) => {
      asked.push(a.kind);
      return true;
    };
    const page = await open("form-enter.html");
    const deps = scriptedDeps([{ role: "textbox", name: "Card holder" }, PRESS], "never");
    const paid = (p: Page) => async () => (await sent(p)) !== undefined;
    const first = await new Agent(page, config, {
      ...deps,
      store,
      confirm,
      isDone: paid(page),
    }).run("pay");
    expect(first.transitions.map((t) => t.action.kind)).toEqual(["fill", "press"]);
    expect(await sent(page)).toEqual(["pay"]);
    expect(asked).toEqual(["press"]);

    const again = await open("form-enter.html");
    const replay = { ...throwingDeps(), store, confirm, isDone: paid(again) };
    const second = await new Agent(again, config, replay).run("pay");
    expect(second).toMatchObject({ success: true, llmCalls: 0 });
    expect(second.transitions.map((t) => t.decidedBy)).toEqual(["graph", "graph"]);
    expect(await sent(again)).toEqual(["pay"]);
    expect(asked).toEqual(["press", "press"]);

    const denied = await open("form-enter.html");
    const refused = await new Agent(denied, config, { ...throwingDeps(), store }).run("pay");
    expect(refused.success).toBe(false);
    expect(await sent(denied)).toBeUndefined();
  });

  it("lets Enter through in a form with a harmless submit button", async () => {
    const page = await open("form-enter.html");
    const deps = scriptedDeps([{ role: "searchbox", name: "Find products" }, PRESS], "never");
    await new Agent(page, FIELD("Find products", "products"), deps).run("search");
    expect(await sent(page)).toEqual(["search"]);
  });

  it("denies Enter when the form's submit control has no readable name", async () => {
    const page = await open("form-enter.html");
    const logs: string[] = [];
    const deps = scriptedDeps([{ role: "textbox", name: "Coupon code" }, PRESS], "never");
    const agent = new Agent(page, FIELD("Coupon code", "coupon"), {
      ...deps,
      logger: { warn: (m) => logs.push(m) },
    });
    await agent.run("apply coupon");
    expect(await sent(page)).toBeUndefined();
    expect(logs.some((l) => l.includes("form submit control without a readable label"))).toBe(true);
  });

  it("lets Enter through in a field without any submit control or form meaning", async () => {
    const page = await open("form-enter.html");
    const deps = scriptedDeps([{ role: "textbox", name: "Newsletter email" }, PRESS], "never");
    await new Agent(page, FIELD("Newsletter email", "email"), deps).run("subscribe");
    expect(await sent(page)).toEqual(["named"]);
  });
});
