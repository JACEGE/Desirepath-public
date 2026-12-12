import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Transition } from "@desirepath/core";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import { type Harness, scriptedDeps, startHarness } from "./testing/harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const config = { variables: { email: "me@example.com", password: "hunter2" } };
const LOGIN = [
  { role: "textbox", name: "Email" },
  { role: "textbox", name: "Password" },
  { role: "button", name: "Sign in" },
];

/** Every distinct edge the store holds for the states a run started from. */
async function edges(store: SqliteGraphStore, transitions: Transition[]): Promise<Transition[]> {
  const froms = new Map(transitions.map((t) => [t.from.hash, t.from]));
  const all = await Promise.all([...froms.values()].map((f) => store.outgoing(f)));
  return all.flat();
}

describe("Agent login (rung 3 only)", () => {
  it("logs in, records every edge with placeholders and side effects", async () => {
    const page = await h.newPage();
    await page.goto(`${h.server.baseUrl}/login.html`);
    const store = new SqliteGraphStore(":memory:");
    const deps = scriptedDeps(LOGIN, "Log out");
    const agent = new Agent(page, config, { ...deps, store });
    const result = await agent.run("log in");

    expect(result).toMatchObject({ success: true, steps: 3, reason: "goal reached" });
    // 3 decisions + 3 done-checks (after each step); fills resolve by name, no LLM call.
    expect(result.llmCalls).toBe(6);
    expect(result.transitions.map((t) => [t.action.kind, t.decidedBy])).toEqual([
      ["fill", "llm"],
      ["fill", "llm"],
      ["click", "llm"],
    ]);
    const [email, password, signIn] = result.transitions;
    expect(email?.action).toMatchObject({ value: "%email%", target: { name: "Email" } });
    expect(password?.action).toMatchObject({ value: "%password%" });
    // Fills are flagged so loop erasure never drops them; Sign in has cookie + POST.
    expect([email?.sideEffect, password?.sideEffect, signIn?.sideEffect]).toEqual([
      true,
      true,
      true,
    ]);
    expect(signIn?.from.hash).not.toBe(signIn?.to.hash);
    expect(email?.from).toEqual(email?.to);

    const stored = await edges(store, result.transitions);
    expect(stored).toHaveLength(3);
    expect(JSON.stringify(stored)).not.toContain("hunter2");
    expect(JSON.stringify(stored)).not.toContain("me@example.com");
    expect(await page.getByRole("button", { name: "Log out" }).isVisible()).toBe(true);
    expect(await page.getByRole("textbox", { name: "Email" }).count()).toBe(0);
    store.close();
  });

  it("rejects an empty submit: inline alert, no dashboard, no session", async () => {
    for (const path of ["login.html", "login-v2.html", "login-modal.html"]) {
      const page = await h.newPage();
      await page.goto(`${h.server.baseUrl}/${path}`);
      await page.evaluate("document.getElementById('consent-backdrop')?.remove()");
      await page.getByRole("button", { name: "Sign in" }).click();
      expect(await page.getByRole("alert").textContent()).toContain("valid email");
      await page.getByRole("textbox", { name: "Email" }).fill("not-an-email");
      await page.getByRole("button", { name: "Sign in" }).click();
      expect(await page.getByRole("alert").textContent()).toContain("valid email");
      await page.getByRole("textbox", { name: "Email" }).fill("me@example.com");
      await page.getByRole("button", { name: "Sign in" }).click();
      expect(await page.getByRole("alert").textContent()).toContain("password");
      expect(await page.getByRole("button", { name: "Log out" }).count()).toBe(0);
      expect(await page.getByRole("textbox", { name: "Email" }).isVisible()).toBe(true);
      await page.close();
    }
  });

  it("re-offers Sign in after an empty submit once the fields were filled", async () => {
    const page = await h.newPage();
    await page.goto(`${h.server.baseUrl}/login.html`);
    const signIn = { role: "button", name: "Sign in" };
    const script = [signIn, ...LOGIN];
    const result = await new Agent(page, config, scriptedDeps(script, "Log out")).run("log in");
    expect(result).toMatchObject({ success: true, steps: 4, reason: "goal reached" });
    expect(await page.getByRole("button", { name: "Log out" }).isVisible()).toBe(true);
  });

  it("handles the cookie modal first (Accept all = storage side effect)", async () => {
    const page = await h.newPage();
    await page.goto(`${h.server.baseUrl}/login-modal.html`);
    const store = new SqliteGraphStore(":memory:");
    const deps = scriptedDeps([{ role: "button", name: "Accept all" }, ...LOGIN], "Log out");
    const result = await new Agent(page, config, { ...deps, store }).run("log in");
    expect(result.success).toBe(true);
    expect(result.transitions).toHaveLength(4);
    const accept = result.transitions[0];
    expect(accept?.action).toMatchObject({ kind: "click", target: { name: "Accept all" } });
    expect(accept?.sideEffect).toBe(true);
    expect(accept?.from.hash).not.toBe(accept?.to.hash);
    store.close();
  });

  it("fails cleanly (no throw) when the LLM finds nothing", async () => {
    const page = await h.newPage();
    await page.goto(`${h.server.baseUrl}/login.html`);
    const deps = scriptedDeps([{ role: "button", name: "Nonexistent" }], "Log out");
    const agent = new Agent(page, { ...config, dbPath: ":memory:" }, deps);
    const result = await agent.run("log in");
    expect(result).toMatchObject({ success: false, steps: 0 });
    expect(result.reason).toContain("no decision");
    expect((await agent.replay("log in")).success).toBe(false);
    agent.close();
  });
});
