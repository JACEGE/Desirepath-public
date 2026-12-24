import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { runScripted } from "./testing/scriptAnswers.js";
import type { Turn, Wanted } from "./testing/scriptedPlan.js";
import { throwingDeps } from "./testing/throwingDeps.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const TASK = "sign in";
const variables = { user: "ada", password: "hunter22" };
const SIGN_IN: Wanted[] = [
  { kind: "fill", target: "User", variable: "user" },
  { kind: "fill", target: "Password", variable: "password" },
  { kind: "click", target: "Continue" },
];
const WELCOME: Turn = { proof: [{ part: TASK, shownBy: "Welcome back" }] };

async function open(query: string) {
  const page = await h.newPage();
  const before = h.server.requests.length;
  await page.goto(`${h.server.baseUrl}/late-sign-in.html?${query}`);
  const sent = () => h.server.requests.slice(before);
  return { page, sent, isLeaked: () => sent().some((line) => line.includes(variables.password)) };
}

describe("signing in on a page whose script comes late", () => {
  it("works, also when it is repeated, and never shows the password in an address", async () => {
    const store = new SqliteGraphStore(":memory:");
    const first = await open("late=700");
    const { result } = await runScripted({
      page: first.page,
      plans: [SIGN_IN, WELCOME],
      answers: [],
      task: TASK,
      config: { variables },
      deps: { store },
    });
    expect(result).toMatchObject({ success: true, llmCalls: 2 });
    const again = await open("late=700");
    const deps = { ...throwingDeps(), store };
    const repeated = await new Agent(again.page, { variables }, deps).run(TASK);
    expect(repeated).toMatchObject({ success: true, llmCalls: 0 });
    expect(await again.page.locator("h1").innerText()).toBe("Welcome back");
    expect([first.isLeaked(), again.isLeaked()]).toEqual([false, false]);
    store.close();
  }, 60_000);

  it.each<[string, Turn[], string]>([
    ["the plan", [SIGN_IN], ""],
    [
      "a script",
      [[{ kind: "click", target: "Sign me in" }]],
      `page.getByLabel("Password").fill($password)
page.getByRole("button", { name: "Continue" }).click()`,
    ],
  ])(
    "ends honestly and keeps the password when the script never comes and %s presses the button",
    async (_who, plans, script) => {
      const { page, sent, isLeaked } = await open("late=-1");
      const { result } = await runScripted({
        page,
        plans,
        answers: [script],
        task: TASK,
        config: { variables, maxSteps: 6, recovery: { enabled: false } },
      });
      expect(result.success).toBe(false);
      expect(sent().some((line) => /password=( |&|$)/.test(line))).toBe(true);
      expect(isLeaked()).toBe(false);
    },
    60_000,
  );

  it("leaves the page to the caller once the run is over", async () => {
    const { page, isLeaked } = await open("late=-1");
    await runScripted({
      page,
      plans: [SIGN_IN.slice(0, 2), WELCOME],
      answers: [""],
      task: TASK,
      config: { variables, maxSteps: 4, recovery: { enabled: false } },
    });
    expect(isLeaked()).toBe(false);
    await page.locator("button").click();
    await expect.poll(isLeaked).toBe(true);
  }, 60_000);
});
