import { join } from "node:path";
import { Stagehand } from "@browserbasehq/stagehand";
import { requestPatch } from "../meter/installFetch.js";
import { stagehand375BodyPatch } from "./anthropicPatch.js";
import { LIMITS, type AgentOutcome, type RunContext } from "./types.js";

/** Stagehand 3.7.5 on the local Chromium, agent mode, Haiku 5.5. See docs/benchmark.md for the choices. */
export const STAGEHAND_MODEL = "anthropic/claude-haiku-5-5";

export type StagehandMode = "plain" | "cached";

const humanize = (name: string): string =>
  name
    .replace(/([A-Z])/g, " $1")
    .toLowerCase()
    .trim();

/** Stagehand's variables feature: the model sees names and descriptions, values are substituted at runtime. */
function variablesFor(vars: Readonly<Record<string, string>>) {
  return Object.fromEntries(
    Object.entries(vars).map(([k, value]) => [k, { value, description: humanize(k) }]),
  );
}

/**
 * Systems B (plain) and C (cached): one agent.execute() for the goal. BENCH_SH_AGENT_MODE=dom selects
 * Stagehand's DOM mode instead of the default "hybrid" (hybrid can click coordinates, DOM mode cannot).
 * C sets `cacheDir`, Stagehand's own local cache (docs.stagehand.dev/v3/best-practices/caching): the
 * cold run records the agent's actions there, the warm run replays them with the same goal, start URL
 * and agent config. B sets no cacheDir. Run 2 of C uses the same stateDir as run 1.
 */
export async function runStagehand(
  ctx: RunContext,
  mode: StagehandMode,
  apiKey: string,
): Promise<AgentOutcome> {
  const stagehand = new Stagehand({
    env: "LOCAL",
    localBrowserLaunchOptions: { cdpUrl: ctx.cdpUrl },
    model: { modelName: STAGEHAND_MODEL, apiKey },
    experimental: true, // required for agent mode "hybrid" (harmless for "dom")
    verbose: 0,
    disablePino: true,
    disableAPI: true,
    serverCache: false,
    ...(mode === "cached" ? { cacheDir: join(ctx.stateDir, "stagehand-cache") } : {}),
  });
  await stagehand.init();
  requestPatch.anthropic = stagehand375BodyPatch;
  try {
    const agent = stagehand.agent({
      mode: process.env["BENCH_SH_AGENT_MODE"] === "dom" ? "dom" : "hybrid",
    });
    const started = performance.now();
    const variables = variablesFor(ctx.task.variables);
    const result = await agent.execute({
      instruction: ctx.task.goal,
      maxSteps: LIMITS.maxSteps,
      signal: AbortSignal.timeout(LIMITS.runMs),
      ...(Object.keys(variables).length > 0 ? { variables } : {}),
    });
    return {
      claimedDone: result.success && result.completed,
      steps: result.actions.length,
      reason: result.message.slice(0, 300),
      wallMs: Math.round(performance.now() - started),
    };
  } finally {
    requestPatch.anthropic = undefined;
    await stagehand.close();
  }
}
