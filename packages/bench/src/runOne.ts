import type { AheadCall } from "./ahead/aheadCall.js";
import { AheadWatch } from "./ahead/AheadWatch.js";
import { BudgetExceededError } from "./meter/BudgetExceededError.js";
import type { CostLedger } from "./meter/CostLedger.js";
import type { installMeteredFetch } from "./meter/installFetch.js";
import type { UsageMeter } from "./meter/UsageMeter.js";
import { openBrowser } from "./browser.js";
import type { FacadeLoopName } from "./runners/facadeLoops.js";
import { runDesirepath, type DesirepathSetup } from "./runners/runDesirepath.js";
import { runStagehand } from "./runners/runStagehand.js";
import { runStagehandV4 } from "./runners/runStagehandV4.js";
import type { AgentOutcome, RunContext } from "./runners/types.js";
import type { RunRecord, SystemId } from "./store/record.js";
import type { CheckResult, Task, TaskContext } from "./tasks/index.js";

export type Shared = {
  meter: UsageMeter;
  ledger: CostLedger;
  fetchHook: ReturnType<typeof installMeteredFetch>;
  desirepath: DesirepathSetup;
  anthropicKey: string;
  taskContext: TaskContext;
  cdpPort: number;
};

export type RunSpec = { task: Task; system: SystemId; rep: number; run: 1 | 2; stateDir: string };

const FACADE_LOOP: Partial<Record<SystemId, FacadeLoopName>> = {
  "stagehand-v4": "published",
  "stagehand-v4-tuned": "tuned",
};

const errorText = (e: unknown): string =>
  (e instanceof Error ? e.message : String(e)).slice(0, 300);

function dispatch(spec: RunSpec, ctx: RunContext, shared: Shared): Promise<AgentOutcome> {
  if (spec.system === "desirepath") return runDesirepath(ctx, shared.desirepath);
  const loop = FACADE_LOOP[spec.system];
  if (loop) return runStagehandV4(ctx, loop, shared.anthropicKey);
  return runStagehand(
    ctx,
    spec.system === "stagehand-cache" ? "cached" : "plain",
    shared.anthropicKey,
  );
}

/** Polls the checker until it passes once; remembers when and how many LLM calls had been made. */
function trackFirstFound(task: Task, page: RunContext["page"], shared: Shared) {
  const started = performance.now();
  const found: { ms?: number; llmCalls?: number } = {};
  const timer = setInterval(() => {
    if (found.ms !== undefined) return;
    void task
      .check(page)
      .then((r) => {
        if (!r.ok || found.ms !== undefined) return;
        found.ms = Math.round(performance.now() - started);
        found.llmCalls = shared.meter.peek().llmCalls;
      })
      .catch(() => {});
  }, 500);
  return { found, stop: () => clearInterval(timer) };
}

async function safeAhead(watch: AheadWatch): Promise<AheadCall[] | undefined> {
  try {
    return await watch.calls();
  } catch (e) {
    process.stdout.write(`reading ahead was not measured: ${errorText(e)}\n`);
    return undefined;
  }
}

async function safeCheck(task: Task, page: RunContext["page"]): Promise<CheckResult> {
  try {
    return await task.check(page);
  } catch (e) {
    return { ok: false, detail: `checker error: ${errorText(e)}` };
  }
}

/** One run of one system on one task: own browser, first page load outside the timer, independent checker. */
export async function runOne(spec: RunSpec, shared: Shared): Promise<RunRecord> {
  const { task } = spec;
  const browser = await openBrowser(shared.cdpPort, {
    extensions: FACADE_LOOP[spec.system] !== undefined,
  });
  try {
    await browser.page.goto(task.startUrl(shared.taskContext), { waitUntil: "load" });
    // SPA start pages (todomvc, toolshop) render after "load"; both systems get a settled page.
    await browser.page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
    const ctx: RunContext = {
      task,
      page: browser.page,
      cdpUrl: browser.cdpUrl,
      stateDir: spec.stateDir,
    };
    const watch = spec.system === "desirepath" ? new AheadWatch(browser.page) : undefined;
    const desirepath = watch?.over(shared.desirepath) ?? shared.desirepath;
    shared.meter.begin();
    const tracker = task.trackFirst ? trackFirstFound(task, browser.page, shared) : undefined;
    const begun = performance.now();
    let outcome: AgentOutcome;
    try {
      outcome = await dispatch(spec, ctx, { ...shared, desirepath });
    } catch (e) {
      if (e instanceof BudgetExceededError) throw e;
      outcome = {
        claimedDone: false,
        steps: 0,
        reason: `error: ${errorText(e)}`,
        wallMs: Math.round(performance.now() - begun),
      };
    }
    tracker?.stop();
    await shared.fetchHook.settle();
    const usage = shared.meter.end();
    const check = await safeCheck(task, browser.page);
    return toRecord({
      spec,
      outcome,
      usage,
      check,
      finalUrl: browser.page.url(),
      found: tracker?.found,
      ahead: watch && (await safeAhead(watch)),
    });
  } finally {
    await browser.close();
  }
}

function toRecord(a: {
  spec: RunSpec;
  outcome: AgentOutcome;
  usage: ReturnType<UsageMeter["end"]>;
  check: CheckResult;
  finalUrl: string;
  found?: { ms?: number; llmCalls?: number };
  ahead?: AheadCall[] | undefined;
}): RunRecord {
  const { spec, outcome, usage, check } = a;
  return {
    task: spec.task.id,
    system: spec.system,
    rep: spec.rep,
    run: spec.run,
    success: check.ok,
    checkDetail: check.detail,
    claimedDone: outcome.claimedDone,
    wallMs: outcome.wallMs,
    llmCalls: usage.llmCalls,
    jevCalls: usage.jevCalls,
    inputTokens: usage.input,
    outputTokens: usage.output,
    cacheReadTokens: usage.cacheRead,
    cacheWriteTokens: usage.cacheWrite,
    costUsd: usage.costUsd,
    estimatedCalls: usage.estimatedCalls,
    steps: outcome.steps,
    ...(outcome.rungs ? { rungs: outcome.rungs } : {}),
    ...(outcome.phaseMs ? { phaseMs: outcome.phaseMs } : {}),
    ...(outcome.repeat ? { repeat: outcome.repeat } : {}),
    reason: outcome.reason,
    ...(check.ok
      ? {}
      : {
          failureReason: `${outcome.claimedDone ? "claimed done, " : ""}${outcome.reason} | check: ${check.detail}`,
        }),
    ...(a.found?.ms === undefined
      ? {}
      : { firstFoundMs: a.found.ms, llmCallsAtFound: a.found.llmCalls }),
    finalUrl: a.finalUrl,
    finishedAt: new Date().toISOString(),
    ...(a.ahead ? { ahead: a.ahead } : {}),
  };
}
