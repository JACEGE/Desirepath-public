import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Agent } from "./Agent.js";
import { type Harness, scriptedDeps, startHarness } from "./testing/harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

describe("goal text", () => {
  it("reaches every model call exactly as written", async () => {
    const page = await h.newPage();
    await page.goto(`${h.server.baseUrl}/login.html`);
    const deps = scriptedDeps([{ role: "textbox", name: "Email" }], "never");
    const task = "Sign in as Ada Lovelace, please!";
    const config = { variables: { email: "me@example.com" }, dbPath: ":memory:" };
    await new Agent(page, config, deps).run(task);
    const prompts = deps.llm.doGenerateCalls.map((c) => JSON.stringify(c.prompt));
    expect(prompts.length).toBeGreaterThan(1);
    for (const prompt of prompts) expect(prompt).toContain(task);
  });
});
