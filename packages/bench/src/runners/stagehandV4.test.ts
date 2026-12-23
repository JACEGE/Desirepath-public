import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { stagehandBodyPatch } from "./anthropicPatch.js";
import { runFacadeAgent } from "./facadeAgent.js";
import { goalPrompt, redact } from "./runStagehandV4.js";
import { loadFacade, type FacadeTools } from "./stagehandFacade.js";

afterEach(() => vi.unstubAllGlobals());

describe("goalPrompt", () => {
  it("keeps the goal text and adds start url and values", () => {
    const prompt = goalPrompt("log in", "http://x/", { password: "pw1" });
    expect(prompt.startsWith("log in\n\n")).toBe(true);
    expect(prompt).toContain("on this url: http://x/");
    expect(prompt).toContain("- password: pw1");
    expect(goalPrompt("log in", "http://x/", {})).not.toContain("Values");
  });
  it("redacts values from what is stored", () => {
    expect(redact("typed pw1", { password: "pw1" })).toBe("typed %password%");
  });
});

const RequestSchema = z.looseObject({
  system: z.array(z.object({ text: z.string() })),
  tools: z.array(z.looseObject({ name: z.string() })),
  tool_choice: z.object({ type: z.string() }),
});

const reply = (content: unknown[], stop: string): Response =>
  Response.json({
    id: "m",
    type: "message",
    role: "assistant",
    model: "claude-haiku-5-5",
    content,
    stop_reason: stop,
    usage: { input_tokens: 1, output_tokens: 1 },
  });

describe("runFacadeAgent", () => {
  it("sends the facade prompt and tools over the global fetch and runs the tool calls", async () => {
    const { contract } = await loadFacade();
    const replies = [
      reply([{ type: "tool_use", id: "t1", name: "run", input: { code: "return 1" } }], "tool_use"),
      reply([{ type: "text", text: "done" }], "end_turn"),
    ];
    const bodies: string[] = [];
    vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
      bodies.push(String(init.body));
      return replies.shift();
    });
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
      signal: AbortSignal.timeout(5000),
    });
    expect(result).toEqual({ text: "done", steps: 2, finished: true });
    expect(facade.run).toHaveBeenCalledWith("return 1");
    const first = RequestSchema.parse(JSON.parse(bodies[0] ?? ""));
    expect(first.system[0]?.text).toBe(contract.FACADE_AGENT_INSTRUCTIONS);
    expect(first.tools.map((t) => t.name)).toEqual(["run", "snapshot", "screenshot"]);
    expect(stagehandBodyPatch(first)).toMatchObject({
      thinking: { type: "disabled" },
      tool_choice: { type: "auto", disable_parallel_tool_use: true },
    });
    expect(bodies[1]).toContain("one");
  });
});
