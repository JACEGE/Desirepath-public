import type { Stagehand } from "stagehand-v4";
import { z } from "zod";

/**
 * Browserbase's own Stagehand v4 tool surface (run / snapshot / screenshot) with its tool descriptions, input
 * schemas and agent system prompt, taken unchanged from the published @browserbasehq/eve 0.3.0 (pins
 * Stagehand 4.5.0). The package the docs' AI SDK example imports (@browserbasehq/stagehand-integrations) is
 * not on npm; eve ships the same compiled facade but only exports its Eve tools, hence the path imports.
 */
export type FacadeTools = {
  run(code: string): Promise<unknown>;
  runActions(actions: unknown[]): Promise<unknown>;
  snapshot(options: { includeIframes?: boolean }): Promise<string>;
  screenshot(options: {
    fullPage?: boolean;
    type?: "png" | "jpeg";
    quality?: number;
  }): Promise<{ data: string; mimeType: string }>;
};

type Parser<T> = { parse(input: unknown): T };
const parser = <T>() =>
  z.custom<Parser<T>>((v) => typeof (v as Partial<Parser<T>> | undefined)?.parse === "function");

const ContractSchema = z.object({
  FACADE_AGENT_INSTRUCTIONS: z.string(),
  FACADE_TOOLS: z.array(
    z.object({
      name: z.enum(["run", "snapshot", "screenshot"]),
      description: z.string(),
      inputSchema: z.record(z.string(), z.unknown()),
    }),
  ),
  CodeModeRunInputSchema: parser<{ code?: string; actions?: unknown[] }>(),
  SnapshotInputSchema: parser<{ includeIframes?: boolean }>(),
  ScreenshotInputSchema: parser<Parameters<FacadeTools["screenshot"]>[0]>(),
});
export type FacadeContract = z.infer<typeof ContractSchema>;

const ToolsModuleSchema = z.object({
  StagehandFacadeTools: z.custom<new (stagehand: Stagehand) => FacadeTools>(
    (v) => typeof v === "function",
  ),
});

const load = async (file: string): Promise<unknown> => {
  const url = new URL(
    `./extension/lib/core/facade/${file}`,
    import.meta.resolve("@browserbasehq/eve"),
  );
  return import(/* @vite-ignore */ url.href);
};

export async function loadFacade() {
  const contract = ContractSchema.parse(await load("contract.mjs"));
  const { StagehandFacadeTools } = ToolsModuleSchema.parse(await load("tools.mjs"));
  return { contract, StagehandFacadeTools };
}
