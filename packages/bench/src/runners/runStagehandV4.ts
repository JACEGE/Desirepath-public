import { localBrowser, Stagehand } from "stagehand-v4";
import { requestPatch } from "../meter/installFetch.js";
import { stagehandBodyPatch } from "./anthropicPatch.js";
import { runFacadeAgent } from "./facadeAgent.js";
import { loadFacade } from "./stagehandFacade.js";
import { LIMITS, type AgentOutcome, type RunContext } from "./types.js";

export const STAGEHAND_V4_MODEL = "claude-haiku-5-5";

/**
 * v4 has no variables mechanism for a tool loop (only for act()/observe(), which the facade does not offer), so
 * the values go into the prompt. The start URL line is the one Stagehand 3.7.5 puts into its agent prompt.
 */
export function goalPrompt(
  goal: string,
  url: string,
  variables: Readonly<Record<string, string>>,
): string {
  const values = Object.entries(variables).map(([name, value]) => `- ${name}: ${value}`);
  return [
    goal,
    `You are starting your task on this url: ${url}`,
    ...(values.length > 0 ? [`Values for form fields:\n${values.join("\n")}`] : []),
  ].join("\n\n");
}

/** Keeps variable values out of stored records. */
export const redact = (text: string, variables: Readonly<Record<string, string>>): string =>
  Object.entries(variables).reduce(
    (out, [name, value]) => (value ? out.replaceAll(value, `%${name}%`) : out),
    text,
  );

/**
 * System D: Stagehand 4.5.0 on the same local browser. v4 has no agent(), so this is Browserbase's tool
 * surface in a Vercel AI SDK tool loop (docs/benchmark.md, "Setup"). No local cache: cold run only.
 * No Stagehand model is configured (the example's default), so the only model calls are the loop's own,
 * made in this process through the metered fetch.
 */
export async function runStagehandV4(ctx: RunContext, apiKey: string): Promise<AgentOutcome> {
  const { contract, StagehandFacadeTools } = await loadFacade();
  const browser = await localBrowser.connect({ cdpUrl: ctx.cdpUrl });
  const stagehand = await Stagehand.create({ browser, logging: { level: "off" } });
  requestPatch.anthropic = stagehandBodyPatch;
  try {
    const facade = new StagehandFacadeTools(stagehand);
    const prompt = goalPrompt(ctx.task.goal, ctx.page.url(), ctx.task.variables);
    const started = performance.now();
    const result = await runFacadeAgent({
      contract,
      facade,
      apiKey,
      modelId: STAGEHAND_V4_MODEL,
      prompt,
      signal: AbortSignal.timeout(LIMITS.runMs),
    });
    return {
      claimedDone: result.finished,
      steps: result.steps,
      reason: redact(result.text || "step limit reached", ctx.task.variables).slice(0, 300),
      wallMs: Math.round(performance.now() - started),
    };
  } finally {
    requestPatch.anthropic = undefined;
    await stagehand.close();
  }
}
