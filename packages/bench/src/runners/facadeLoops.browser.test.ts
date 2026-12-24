import { mkdtempSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { CostLedger } from "../meter/CostLedger.js";
import { installMeteredFetch } from "../meter/installFetch.js";
import { UsageMeter } from "../meter/UsageMeter.js";
import { runOne, type Shared } from "../runOne.js";
import type { SystemId } from "../store/record.js";
import { startLocalServers, type LocalServers } from "../tasks/localServer.js";
import { nestedWorkspace } from "../tasks/nestedWorkspace.js";
import { fail, pass, type Task } from "../tasks/types.js";
import type { DesirepathSetup } from "./runDesirepath.js";
import { billed, calls, says, scriptedAnthropic, textOf } from "./testing/scriptedAnthropic.js";
import type { AnthropicRequest, Turn } from "./testing/scriptedAnthropic.js";

const CODE = "pw-4711";
const guestList: Task = {
  ...nestedWorkspace,
  id: "guest-list",
  startUrl: ({ localBase }) => `${localBase}/guest-list.html`,
  goal: "Put Ada on the guest list",
  variables: { doorCode: CODE },
  async check(page) {
    const status = await page.locator("#status").innerText();
    const code = await page.evaluate("window.__code");
    return status === "Ada is on the list" && code === CODE ? pass(status) : fail(status);
  },
};

let servers: LocalServers;
beforeAll(async () => {
  servers = await startLocalServers({ local: 0, frame: 0 });
});
afterAll(() => servers.close());
afterEach(() => vi.unstubAllGlobals());

const freePort = (): Promise<number> =>
  new Promise((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

async function play(system: SystemId, turns: readonly Turn[]) {
  const model = scriptedAnthropic(turns);
  vi.stubGlobal("fetch", model.fetch);
  const stateDir = mkdtempSync(join(tmpdir(), "bench-loop-"));
  const sinks = { meter: new UsageMeter(), ledger: new CostLedger(join(stateDir, "l.jsonl"), 5) };
  const fetchHook = installMeteredFetch(sinks);
  const shared: Shared = {
    ...sinks,
    fetchHook,
    desirepath: {} as DesirepathSetup,
    anthropicKey: "k",
    taskContext: servers,
    cdpPort: await freePort(),
  };
  try {
    const record = await runOne({ task: guestList, system, rep: 1, run: 1, stateDir }, shared);
    return { record, requests: model.requests };
  } finally {
    fetchHook.restore();
  }
}

const idIn = (request: AnthropicRequest, element: string): string =>
  new RegExp(`\\[([\\d-]+)\\] ${element}`).exec(textOf(request))?.[1] ?? "not shown";

const FIRST = { input_tokens: 10, cache_creation_input_tokens: 2000, output_tokens: 50 };
const LATER = {
  input_tokens: 5,
  cache_creation_input_tokens: 300,
  cache_read_input_tokens: 2000,
  output_tokens: 20,
};

describe("Stagehand 4.5 on a page, with a scripted model", () => {
  it("tuned: acts on the snapshot of its prompt and reads the page in the answer", async () => {
    const { record, requests } = await play("stagehand-v4-tuned", [
      (request) => {
        const actions = [
          { op: "fill", id: idIn(request, "textbox: Guest"), value: "Ada" },
          { op: "fill", id: idIn(request, "textbox: Door code"), value: CODE },
          { op: "click", id: idIn(request, "button: Add guest") },
        ];
        return billed(calls({ name: "run", input: { actions } }), FIRST);
      },
      () => billed(says(`Ada is on the list, the code was ${CODE}`), LATER),
    ]);
    expect(record).toMatchObject({
      system: "stagehand-v4-tuned",
      success: true,
      claimedDone: true,
      steps: 2,
      llmCalls: 2,
      cacheWriteTokens: 2300,
      cacheReadTokens: 2000,
      reason: "Ada is on the list, the code was %doorCode%",
    });
    expect(record.costUsd).toBeCloseTo(
      (15 * 0.1 + 2300 * 0.125 + 2000 * 0.01 + 70 * 0.5) / 1e6,
      12,
    );
    expect(JSON.stringify(record)).not.toContain(CODE);
    expect(textOf(requests[0])).toContain("Nobody yet");
    expect(textOf(requests[1])).toMatch(/Page now:.*Ada is on the list/);
    for (const request of requests) expect(request["cache_control"]).toEqual({ type: "ephemeral" });
  }, 60_000);

  it("published: gets no page unasked and no caching; calls of one turn run one after another", async () => {
    const start = `await page.getByLabel("Guest").type("Ad", { delay: 50 });`;
    const rest = `await page.getByLabel("Guest").type("a");
      await page.getByLabel("Door code").fill("${CODE}");
      await page.getByRole("button", { name: "Add guest" }).click();
      return "added";`;
    const { record, requests } = await play("stagehand-v4", [
      () =>
        calls(
          { name: "run", input: { code: start } },
          { name: "run", input: { code: rest } },
          { name: "snapshot", input: {} },
        ),
      () => says(`done with ${CODE}`),
    ]);
    expect(record).toMatchObject({ success: true, steps: 2, reason: "done with %doorCode%" });
    expect(textOf(requests[0])).not.toContain("Nobody yet");
    expect(textOf(requests[1])).toMatch(/added.*Ada is on the list/);
    expect(textOf(requests[1])).not.toContain("Page now:");
    for (const request of requests) {
      expect(request["cache_control"]).toBeUndefined();
      expect(request.tool_choice).toEqual({ type: "auto" });
    }
  }, 60_000);
});
