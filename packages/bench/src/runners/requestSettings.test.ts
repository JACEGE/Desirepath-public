import type { Page } from "playwright";
import { afterEach, describe, expect, it, vi } from "vitest";
import { requestPatch } from "../meter/installFetch.js";
import { nestedWorkspace } from "../tasks/nestedWorkspace.js";
import { runFacadeAgent } from "./facadeAgent.js";
import { runStagehand } from "./runStagehand.js";
import { loadFacade, type FacadeTools } from "./stagehandFacade.js";
import { executed } from "./testing/fakeStagehand375.js";
import { calls, says, scriptedAnthropic } from "./testing/scriptedAnthropic.js";
import type { RunContext } from "./types.js";

vi.mock("@browserbasehq/stagehand", () => import("./testing/fakeStagehand375.js"));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const page = { url: () => "http://127.0.0.1/" } as Page;
const context: RunContext = { task: nestedWorkspace, page, cdpUrl: "", stateDir: "/nowhere" };
const auto = { tool_choice: { type: "auto" }, max_tokens: 9 };

async function sentBy375(body: Record<string, unknown>): Promise<unknown> {
  await runStagehand(context, "plain", "k");
  return executed.patch?.(body);
}

describe("request settings", () => {
  it("make Stagehand 3.7.5 call one tool at a time, without thinking", async () => {
    expect(await sentBy375(auto)).toEqual({
      max_tokens: 9,
      thinking: { type: "disabled" },
      tool_choice: { type: "auto", disable_parallel_tool_use: true },
    });
    expect(requestPatch.anthropic).toBeUndefined();
    vi.stubEnv("BENCH_SH_SERIAL", "0");
    expect(await sentBy375(auto)).toEqual({ ...auto, thinking: { type: "disabled" } });
  });

  it("let Stagehand 4.5 call several tools in one turn, without thinking", async () => {
    const model = scriptedAnthropic([
      () => calls({ name: "run", input: { code: "return 1" } }, { name: "snapshot", input: {} }),
      () => says("done"),
    ]);
    vi.stubGlobal("fetch", model.fetch);
    const { contract } = await loadFacade();
    const order: string[] = [];
    const facade = {
      run: async () => order.push("run"),
      snapshot: async () => String(order.push("snapshot")),
    } as unknown as FacadeTools;
    const result = await runFacadeAgent({
      contract,
      facade,
      apiKey: "k",
      modelId: "claude-haiku-5-5",
      prompt: "goal",
      cached: false,
      signal: AbortSignal.timeout(5000),
    });
    expect(result).toEqual({ text: "done", steps: 2, finished: true });
    expect(order).toEqual(["run", "snapshot"]);
    for (const request of model.requests) {
      expect(request["thinking"]).toEqual({ type: "disabled" });
      expect(request.tool_choice).toEqual({ type: "auto" });
    }
  });
});
