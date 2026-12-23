import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Agent } from "./Agent.js";
import { isHumanCheckPage } from "./humanCheck.js";
import { type Harness, startHarness } from "./testing/harness.js";
import { type Turn, nameGrounder, scriptedPlanner } from "./testing/scriptedPlan.js";
import { throwingDeps } from "./testing/throwingDeps.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const LONG = `<p>${"A normal shop page with a lot to read. ".repeat(60)}</p>`;
const TICK = "<button onclick=\"top.postMessage('used','*')\">I'm not a robot</button>";

/** A page whose `/captcha` frame reports every use of its control. */
async function run(body: string, turns: Turn[]) {
  const page = await h.newPage();
  await page.route("http://shop.test/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: route.request().url().includes("captcha")
        ? TICK
        : `<script>window.used=0;onmessage=()=>{window.used++}</script>${body}`,
    }),
  );
  await page.goto("http://shop.test/");
  await page.waitForLoadState("networkidle");
  const planner = scriptedPlanner(turns);
  const deps = { ...throwingDeps(), planner, grounder: nameGrounder() };
  const result = await new Agent(page, { dbPath: ":memory:" }, deps).run("open the product");
  return { result, planner, used: await page.evaluate("window.used") };
}

const frame = (w: number, height: number) =>
  `<iframe src="/captcha/box" width="${w}" height="${height}"></iframe>`;

describe("human checks", () => {
  it("stops at a wall before any model is asked", async () => {
    const { result, planner } = await run("<h1>Security check</h1><a href='/x'>here</a>", []);
    expect(result).toMatchObject({ success: false, humanCheck: true, steps: 0 });
    expect(planner.requests).toHaveLength(0);
  });

  it("stops when a challenge is open over a normal page", async () => {
    const { result, planner, used } = await run(LONG + frame(400, 580), []);
    expect(result).toMatchObject({ success: false, humanCheck: true });
    expect(planner.requests).toHaveLength(0);
    expect(used).toBe(0);
  });

  it("never operates the checkbox, even when the plan says so", async () => {
    const tick: Turn = [{ kind: "click", target: "I'm not a robot" }];
    const { result, planner, used } = await run(LONG + frame(300, 74), [tick]);
    expect(result).toMatchObject({ success: false, humanCheck: true });
    expect(planner.requests).toHaveLength(1);
    expect(used).toBe(0);
  });

  it("does not mistake ordinary pages for a check", () => {
    const page = { url: "https://a.test/login", title: "Login", text: "" };
    const notice = "Sign in. This site is protected by reCAPTCHA and the Google Privacy Policy.";
    expect(isHumanCheckPage({ ...page, text: notice })).toBe(false);
    const article = { ...page, url: "https://a.test/wiki/CAPTCHA", text: "x".repeat(3000) };
    expect(isHumanCheckPage(article)).toBe(false);
  });
});
