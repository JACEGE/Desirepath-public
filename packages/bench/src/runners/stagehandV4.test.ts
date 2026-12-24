import { afterEach, describe, expect, it, vi } from "vitest";
import { runFacadeAgent } from "./facadeAgent.js";
import { redact } from "./runStagehandV4.js";
import { loadFacade, type FacadeTools } from "./stagehandFacade.js";
import { calls, says, scriptedAnthropic, textOf } from "./testing/scriptedAnthropic.js";

afterEach(() => vi.unstubAllGlobals());

describe("redact", () => {
  it("keeps values out of what is stored", () => {
    expect(redact("typed pw1", { password: "pw1" })).toBe("typed %password%");
  });
});

describe("runFacadeAgent", () => {
  it("sends the facade prompt and tools over the global fetch and runs the tool calls", async () => {
    const { contract } = await loadFacade();
    const model = scriptedAnthropic([
      () => calls({ name: "run", input: { code: "return 1" } }),
      () => says("done"),
    ]);
    vi.stubGlobal("fetch", model.fetch);
    const facade: FacadeTools = {
      run: vi.fn(async () => "one"),
      runActions: vi.fn(),
      snapshot: vi.fn(),
      screenshot: vi.fn(),
    };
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
    expect(facade.run).toHaveBeenCalledWith("return 1");
    const [first, second] = model.requests;
    expect(first?.system?.[0]?.text).toBe(contract.FACADE_AGENT_INSTRUCTIONS);
    expect(first?.tools?.map((t) => t.name)).toEqual(["run", "snapshot", "screenshot"]);
    expect(textOf(second)).toContain("one");
  });
});
