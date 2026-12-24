import { createAnthropic } from "@ai-sdk/anthropic";
import { generateText, isStepCount, jsonSchema, tool, type ToolSet } from "ai";
import type { FacadeContract, FacadeTools } from "./stagehandFacade.js";
import { LIMITS } from "./types.js";

export const asText = (value: unknown): string =>
  typeof value === "string" ? value : (JSON.stringify(value, null, 2) ?? String(value));

/** The facade's three tools as AI SDK tools, answering like its MCP server does. */
export function facadeToolSet(contract: FacadeContract, facade: FacadeTools): ToolSet {
  const spec = (name: "run" | "snapshot" | "screenshot") => {
    const found = contract.FACADE_TOOLS.find((t) => t.name === name);
    if (!found) throw new Error(`facade has no ${name} tool`);
    return { description: found.description, inputSchema: jsonSchema(found.inputSchema) };
  };
  return {
    run: tool({
      ...spec("run"),
      execute: async (raw: unknown) => {
        const input = contract.CodeModeRunInputSchema.parse(raw);
        return asText(
          input.code === undefined
            ? await facade.runActions(input.actions ?? [])
            : await facade.run(input.code),
        );
      },
    }),
    snapshot: tool({
      ...spec("snapshot"),
      execute: (raw: unknown) => facade.snapshot(contract.SnapshotInputSchema.parse(raw)),
    }),
    screenshot: tool({
      ...spec("screenshot"),
      execute: (raw: unknown) => facade.screenshot(contract.ScreenshotInputSchema.parse(raw)),
      toModelOutput: ({ output }) => ({
        type: "content",
        value: [
          { type: "text", text: "Screenshot captured." },
          {
            type: "file",
            data: { type: "data", data: output.data },
            mediaType: output.mimeType,
          },
        ],
      }),
    }),
  };
}

export async function runFacadeAgent(args: {
  contract: FacadeContract;
  facade: FacadeTools;
  apiKey: string;
  modelId: string;
  prompt: string;
  cached: boolean;
  signal: AbortSignal;
}) {
  const result = await generateText({
    model: createAnthropic({ apiKey: args.apiKey })(args.modelId),
    tools: facadeToolSet(args.contract, args.facade),
    stopWhen: isStepCount(LIMITS.maxSteps),
    instructions: args.contract.FACADE_AGENT_INSTRUCTIONS,
    prompt: args.prompt,
    abortSignal: args.signal,
    providerOptions: {
      anthropic: {
        thinking: { type: "disabled" },
        ...(args.cached ? { cacheControl: { type: "ephemeral" } } : {}),
      },
    },
  });
  return {
    text: result.text,
    steps: result.steps.length,
    finished: result.finishReason === "stop",
  };
}
