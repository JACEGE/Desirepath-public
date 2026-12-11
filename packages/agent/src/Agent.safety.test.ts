import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { Agent } from "./Agent.js";
import { irreversibleReason } from "./irreversible.js";
import { type Harness, scriptedDeps, startHarness } from "./testing/harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const HTML = `<!doctype html><html><body><header><h1>Account</h1></header>
<main><button id="d" onclick="document.title='deleted'">Delete account</button>
<button onclick="document.body.dataset.ok='1'">Keep going</button></main></body></html>`;

async function accountPage(): Promise<Page> {
  const page = await h.newPage();
  await page.route("**/account.html", (r) => r.fulfill({ contentType: "text/html", body: HTML }));
  await page.goto(`${h.server.baseUrl}/account.html`);
  return page;
}

describe("irreversible actions", () => {
  it("classifies en/de phrases and ignores harmless names", () => {
    const hit = (name: string) => irreversibleReason({ name, role: "button" });
    expect(hit("Delete account")).toBeDefined();
    expect(hit("Jetzt kaufen")).toBeDefined();
    expect(hit("Konto löschen")).toBeDefined();
    expect(hit("Sign in")).toBeUndefined();
    expect(hit("Orders")).toBeUndefined();
    expect(hit("Sender settings")).toBeUndefined();
  });

  it("blocks Delete account without confirm, runs it with confirm", async () => {
    const script = [{ role: "button", name: "Delete account" }];
    const denied = await accountPage();
    const logs: string[] = [];
    const agent = new Agent(
      denied,
      {},
      {
        ...scriptedDeps(script, "never"),
        logger: { warn: (m) => logs.push(m) },
      },
    );
    const result = await agent.run("delete my account", { signal: undefined });
    expect(result.steps).toBe(0);
    expect(await denied.title()).not.toBe("deleted");
    expect(logs.some((l) => l.includes("irreversible"))).toBe(true);
    agent.close();

    const allowed = await accountPage();
    const asked: string[] = [];
    const agent2 = new Agent(
      allowed,
      {},
      {
        ...scriptedDeps(script, "Keep going"),
        confirm: async (a) => {
          asked.push(a.kind);
          return true;
        },
      },
    );
    await agent2.run("delete my account");
    expect(asked).toEqual(["click"]);
    expect(await allowed.title()).toBe("deleted");
    agent2.close();
  });
});

describe("DatasetRecorder hook", () => {
  const script = [{ role: "button", name: "Keep going" }];

  it("is off by default (no files)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "dp-ds-"));
    const agent = new Agent(
      await accountPage(),
      { datasetDir: dir },
      scriptedDeps(script, "never"),
    );
    await agent.run("go");
    expect(await readdir(dir)).toEqual([]);
    agent.close();
  });

  it("writes step-NNN.png/json with role, landmark, scaled boxes when enabled", async () => {
    const dir = await mkdtemp(join(tmpdir(), "dp-ds-"));
    const config = { datasetDir: dir, collectVisionData: true, runId: "run1" };
    const agent = new Agent(await accountPage(), config, scriptedDeps(script, "never"));
    await agent.run("go");
    const files = (await readdir(join(dir, "run1"))).sort();
    expect(files).toEqual(["step-000.json", "step-000.png", "step-001.json", "step-001.png"]);
    const png = await readFile(join(dir, "run1", "step-000.png"));
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    const boxes = JSON.parse(await readFile(join(dir, "run1", "step-000.json"), "utf8"));
    expect(boxes).toHaveLength(2);
    expect(boxes[0]).toMatchObject({ role: "button", landmark: "main", visible: true });
    expect(boxes[0].box.w).toBeGreaterThan(0);
    agent.close();
  });
});
