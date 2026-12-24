import type { Page } from "playwright";
import { afterEach, describe, expect, it, vi } from "vitest";
import { nestedWorkspace } from "../tasks/nestedWorkspace.js";
import { runFacadeAgent } from "./facadeAgent.js";
import { runDesirepath, type DesirepathSetup } from "./runDesirepath.js";
import { runStagehand } from "./runStagehand.js";
import { loadFacade, type FacadeTools } from "./stagehandFacade.js";
import { executed } from "./testing/fakeStagehand375.js";
import { calls, scriptedAnthropic } from "./testing/scriptedAnthropic.js";
import { LIMITS, type RunContext } from "./types.js";

const seen = vi.hoisted(() => ({ config: {} as unknown }));

vi.mock("@desirepath/agent", () => ({
  Agent: class {
    constructor(_page: unknown, config: unknown) {
      seen.config = config;
    }
    run = async () => ({ success: true, steps: 1, reason: "", metrics: { byRung: {} } });
    close = () => {};
  },
}));
vi.mock("@browserbasehq/stagehand", () => import("./testing/fakeStagehand375.js"));

afterEach(() => vi.unstubAllGlobals());

const page = { url: () => "http://127.0.0.1/" } as Page;
const context: RunContext = { task: nestedWorkspace, page, cdpUrl: "", stateDir: "/nowhere" };

describe("limits", () => {
  it("are 40 steps and 120 seconds", () => {
    expect(LIMITS).toMatchObject({ maxSteps: 40, runMs: 120_000 });
  });

  it("reach desirepath", async () => {
    const setup = { defaults: { deps: {} }, warnings: [] } as unknown as DesirepathSetup;
    await runDesirepath(context, setup);
    expect(seen.config).toMatchObject({ maxSteps: 40, timeouts: { runMs: 120_000 } });
  });

  it("reach Stagehand 3.7.5", async () => {
    await runStagehand(context, "plain", "k");
    expect(executed.options).toMatchObject({ maxSteps: 40 });
  });

  it("stop a Stagehand 4.5 loop whose model never ends after 40 turns", async () => {
    const model = scriptedAnthropic([() => calls({ name: "run", input: { code: "return 1" } })]);
    vi.stubGlobal("fetch", model.fetch);
    const { contract } = await loadFacade();
    const run = vi.fn(async () => 1);
    const result = await runFacadeAgent({
      contract,
      facade: { run } as unknown as FacadeTools,
      apiKey: "k",
      modelId: "claude-haiku-5-5",
      prompt: "goal",
      cached: false,
      signal: AbortSignal.timeout(20_000),
    });
    expect(result).toMatchObject({ steps: 40, finished: false });
    expect(run).toHaveBeenCalledTimes(40);
  });
});
