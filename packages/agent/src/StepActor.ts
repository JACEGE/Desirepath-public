import type { Frame, Page } from "playwright";
import { SideEffectMonitor } from "@desirepath/perception";
import { frameOf } from "./frameOf.js";
import { refuseHumanCheck } from "./humanCheck.js";
import type { Logger } from "@desirepath/decision";
import type { Candidate } from "@desirepath/core";
import type { Executor, ExecResult, ExecStep } from "./Executor.js";
import type { StepClock } from "./StepClock.js";
import type { ContentWait } from "./ContentWait.js";
import { NetworkWatch } from "./NetworkWatch.js";
import { markContent, waitForContent } from "./routeSettle.js";
import { DEFAULT_SETTLE, type SettleOptions, waitForSettle } from "./settle.js";

/** `why` = the reason in words a model may read; `error` may quote what was typed. */
export type Failure = { ok: false; error: string; why?: string | undefined };

export type ActOutcome = { ok: true; durationMs: number; sideEffect: boolean } | Failure;

export type ActTimeouts = { actionMs: number; settleMs: number };

const FORM_STATE_ROLES = new Set(["checkbox", "radio", "switch"]);

/**
 * Whether the action changes page state that the fingerprint cannot see: typing, selecting and
 * toggling inputs. Such steps are self-loops in the graph; flagging them keeps loop erasure from
 * dropping them (PLAN: "form fill" counts as a side effect).
 */
export function changesFormState(exec: ExecStep, role: Candidate["role"]): boolean {
  if (exec.kind === "fill" || exec.kind === "select" || exec.kind === "press") return true;
  return exec.kind === "click" && FORM_STATE_ROLES.has(role);
}

/** Runs one action under side-effect monitoring and waits for the page to settle. */
export class StepActor {
  constructor(
    private readonly options: {
      page: Page;
      executor: Executor;
      timeouts: ActTimeouts;
      /** Adaptive settle tuning; defaults to DEFAULT_SETTLE. */
      settle?: SettleOptions;
      /** Records one lap per successful action (per-step latency metric). */
      clock?: StepClock;
      logger: Logger;
      /** Shared by the actors of a run. */
      content?: ContentWait;
    },
  ) {}

  async act(args: { exec: ExecStep; role: string }, signal: AbortSignal): Promise<ActOutcome> {
    const { page, executor, timeouts } = this.options;
    const frame = await frameOf(page, args.exec);
    await refuseHumanCheck(page, args.exec, frame);
    const work = () => executor.execute(args.exec, { signal, timeoutMs: timeouts.actionMs });
    return this.perform({ work, frame, formState: changesFormState(args.exec, args.role) }, signal);
  }

  /** The same around any other way of acting. `frame` = the child frame it acts in. */
  async perform(
    args: { work: () => Promise<ExecResult>; frame: Frame | undefined; formState: boolean },
    signal: AbortSignal,
  ): Promise<ActOutcome> {
    const { page, timeouts, logger } = this.options;
    const { frame: actedIn } = args;
    const started = performance.now();
    const monitor = new SideEffectMonitor();
    const monitoring = await monitor.start(page).then(
      () => true,
      (error: unknown) => {
        logger.warn("side-effect monitor failed to start", { error: String(error) });
        return false;
      },
    );
    await markContent(page);
    const { content } = this.options;
    await content?.remember(page);
    const urlBefore = page.url();
    const network = new NetworkWatch();
    network.start(page);
    const result = await args.work();
    const options = this.options.settle ?? DEFAULT_SETTLE;
    const limits = { signal, timeoutMs: timeouts.settleMs };
    await waitForSettle({ page, options, network }, limits)
      .then(() => waitForContent({ page, options, network, urlBefore }, limits))
      .then(() => (actedIn ? waitForSettle({ page: actedIn, options }, limits) : undefined))
      .then(() => (result.ok ? content?.wait(page, limits) : undefined))
      .catch((error: unknown) => logger.warn("settle failed", { error: String(error) }))
      .finally(() => network.stop());
    const report = monitoring ? await monitor.stop().catch(() => undefined) : undefined;
    if (!result.ok) return { ok: false, error: result.error, why: result.why };
    this.options.clock?.lap();
    return {
      ok: true,
      durationMs: Math.round(performance.now() - started),
      sideEffect: (report?.sideEffect ?? false) || args.formState,
    };
  }
}
