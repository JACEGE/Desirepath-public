import type { Page } from "playwright";
import { SideEffectMonitor } from "@desirepath/perception";
import { frameOf } from "./frameOf.js";
import { refuseHumanCheck } from "./humanCheck.js";
import type { Logger } from "@desirepath/decision";
import type { Candidate } from "@desirepath/core";
import type { Executor, ExecStep } from "./Executor.js";
import type { StepClock } from "./StepClock.js";
import { NetworkWatch } from "./NetworkWatch.js";
import { markContent, waitForContent } from "./routeSettle.js";
import { DEFAULT_SETTLE, type SettleOptions, waitForSettle } from "./settle.js";

export type ActOutcome =
  | { ok: true; durationMs: number; sideEffect: boolean }
  | { ok: false; error: string };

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
    },
  ) {}

  async act(args: { exec: ExecStep; role: string }, signal: AbortSignal): Promise<ActOutcome> {
    const { page, executor, timeouts, logger } = this.options;
    const started = performance.now();
    const actedIn = await frameOf(page, args.exec);
    await refuseHumanCheck(page, args.exec, actedIn);
    const monitor = new SideEffectMonitor();
    const monitoring = await monitor.start(page).then(
      () => true,
      (error: unknown) => {
        logger.warn("side-effect monitor failed to start", { error: String(error) });
        return false;
      },
    );
    await markContent(page);
    const urlBefore = page.url();
    const network = new NetworkWatch();
    network.start(page);
    const result = await executor.execute(args.exec, { signal, timeoutMs: timeouts.actionMs });
    const options = this.options.settle ?? DEFAULT_SETTLE;
    const limits = { signal, timeoutMs: timeouts.settleMs };
    await waitForSettle({ page, options, network }, limits)
      .then(() => waitForContent({ page, options, network, urlBefore }, limits))
      .then(() => (actedIn ? waitForSettle({ page: actedIn, options }, limits) : undefined))
      .catch((error: unknown) => logger.warn("settle failed", { error: String(error) }))
      .finally(() => network.stop());
    const report = monitoring ? await monitor.stop().catch(() => undefined) : undefined;
    if (!result.ok) return { ok: false, error: result.error };
    this.options.clock?.lap();
    return {
      ok: true,
      durationMs: Math.round(performance.now() - started),
      sideEffect: (report?.sideEffect ?? false) || changesFormState(args.exec, args.role),
    };
  }
}
