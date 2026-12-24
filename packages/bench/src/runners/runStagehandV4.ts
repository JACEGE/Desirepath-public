import { localBrowser, Stagehand } from "stagehand-v4";
import { runFacadeAgent } from "./facadeAgent.js";
import { FACADE_LOOPS, type FacadeLoopName } from "./facadeLoops.js";
import { loadFacade } from "./stagehandFacade.js";
import { LIMITS, type AgentOutcome, type RunContext } from "./types.js";

export const STAGEHAND_V4_MODEL = "claude-haiku-5-5";

/** Keeps variable values out of stored records. */
export const redact = (text: string, variables: Readonly<Record<string, string>>): string =>
  Object.entries(variables).reduce(
    (out, [name, value]) => (value ? out.replaceAll(value, `%${name}%`) : out),
    text,
  );

export async function runStagehandV4(
  ctx: RunContext,
  loopName: FacadeLoopName,
  apiKey: string,
): Promise<AgentOutcome> {
  const { contract, StagehandFacadeTools } = await loadFacade();
  const browser = await localBrowser.connect({ cdpUrl: ctx.cdpUrl });
  const stagehand = await Stagehand.create({ browser, logging: { level: "off" } });
  try {
    const facade = new StagehandFacadeTools(stagehand);
    const started = performance.now();
    const loop = await FACADE_LOOPS[loopName](ctx, facade);
    const result = await runFacadeAgent({
      ...loop,
      contract,
      apiKey,
      modelId: STAGEHAND_V4_MODEL,
      signal: AbortSignal.timeout(LIMITS.runMs),
    });
    return {
      claimedDone: result.finished,
      steps: result.steps,
      reason: redact(result.text || "step limit reached", ctx.task.variables).slice(0, 300),
      wallMs: Math.round(performance.now() - started),
    };
  } finally {
    await stagehand.close();
  }
}
