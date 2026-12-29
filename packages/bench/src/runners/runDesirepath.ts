import { join } from "node:path";
import { Agent, createDefaultDeps, type DefaultDeps } from "@desirepath/agent";
import { allowOnly, LIMITS, type AgentOutcome, type RunContext } from "./types.js";

export type DesirepathSetup = { defaults: DefaultDeps; warnings: string[] };

export function setupDesirepath(env: NodeJS.ProcessEnv): DesirepathSetup {
  const warnings: string[] = [];
  const defaults = createDefaultDeps({
    env,
    logger: { warn: (m) => void warnings.push(m) },
  });
  return { defaults, warnings };
}

/**
 * System A: the full stack as shipped (graph replay, Jev, Haiku, UI-DETR + OCR + Haiku vision).
 * No isDone predicate: like Stagehand, the system decides "done" itself (its LLM goal judge).
 * The graph DB lives in the repetition's state dir, so run 1 is cold and run 2 is warm.
 */
export async function runDesirepath(
  ctx: RunContext,
  setup: DesirepathSetup,
): Promise<AgentOutcome> {
  const config = {
    dbPath: join(ctx.stateDir, "desirepath.db"),
    variables: { ...ctx.task.variables },
    maxSteps: LIMITS.maxSteps,
    timeouts: { runMs: LIMITS.runMs },
  };
  const agent = new Agent(ctx.page, config, {
    ...setup.defaults.deps,
    confirm: allowOnly(ctx.task.allow),
  });
  const started = performance.now();
  try {
    const result = await agent.run(ctx.task.goal);
    return {
      claimedDone: result.success,
      steps: result.steps,
      rungs: { ...result.metrics.byRung },
      phaseMs: result.metrics.phaseMs,
      repeat: result.metrics.repeat,
      reason: result.reason,
      wallMs: Math.round(performance.now() - started),
    };
  } finally {
    agent.close();
  }
}
