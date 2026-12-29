import { setTimeout as sleep } from "node:timers/promises";
import type { Frame, Page } from "playwright";
import { SideEffectMonitor } from "@desirepath/perception";
import { frameOf } from "./frameOf.js";
import { refuseHumanCheck } from "./humanCheck.js";
import type { Logger } from "@desirepath/decision";
import type { Candidate } from "@desirepath/core";
import type { Executor, ExecResult, ExecStep } from "./Executor.js";
import { StepClock } from "./StepClock.js";
import type { ContentWait } from "./ContentWait.js";
import { NetworkWatch } from "./NetworkWatch.js";
import { RENDER_GRACE_MS, markContent, waitForContent } from "./routeSettle.js";
import { DEFAULT_SETTLE, type SettleOptions, waitForSettle } from "./settle.js";

/** `why` = the reason in words a model may read; `error` may quote what was typed. */
export type Failure = { ok: false; error: string; why?: string | undefined };

export type ActOutcome =
  /** `busy` = the page still says that it is at work on it. */
  { ok: true; durationMs: number; sideEffect: boolean; busy?: boolean } | Failure;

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
  private readonly clock: StepClock;

  constructor(
    private readonly options: {
      page: Page;
      executor: Executor;
      timeouts: ActTimeouts;
      /** Adaptive settle tuning; defaults to DEFAULT_SETTLE. */
      settle?: SettleOptions;
      /** Records one lap per successful action, and what the action and the page took. */
      clock?: StepClock;
      logger: Logger;
      /** Shared by the actors of a run. */
      content?: ContentWait;
    },
  ) {
    this.clock = options.clock ?? new StepClock();
  }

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
    const { content } = this.options;
    const starting = monitor.start(page).then(
      () => true,
      (error: unknown) => {
        logger.warn("side-effect monitor failed to start", { error: String(error) });
        return false;
      },
    );
    const [monitoring] = await Promise.all([starting, markContent(page), content?.remember(page)]);
    const urlBefore = page.url();
    const network = new NetworkWatch();
    network.start(page);
    const { clock } = this;
    const result = await clock.during("act", args.work());
    const options = this.options.settle ?? DEFAULT_SETTLE;
    const limits = { signal, timeoutMs: timeouts.settleMs };
    const settled = waitForSettle({ page, options, network }, limits)
      .then(() => waitForContent({ page, options, network, urlBefore }, limits))
      .then(() => (actedIn ? waitForSettle({ page: actedIn, options }, limits) : undefined))
      .catch((error: unknown) => logger.warn("settle failed", { error: String(error) }))
      .finally(() => network.stop());
    await clock.during("settle", settled);
    const busy = result.ok && (await clock.during("settle", this.late(signal)));
    const report = monitoring ? await monitor.stop().catch(() => undefined) : undefined;
    if (!result.ok) return { ok: false, error: result.error, why: result.why };
    clock.lap();
    return {
      ok: true,
      durationMs: Math.round(performance.now() - started),
      sideEffect: (report?.sideEffect ?? false) || args.formState,
      busy,
    };
  }

  /** Waits for the answer to what the last step asked a server for, and for the page to show it. */
  async answer(signal: AbortSignal): Promise<"none" | "came" | "late"> {
    const answer = (await this.options.content?.answer(signal)) ?? "none";
    if (answer === "came") await this.settleAgain(signal);
    return answer;
  }

  /** What comes after the page went quiet; true when it is still at work on the step after that. */
  private async late(signal: AbortSignal): Promise<boolean> {
    const { page, content, timeouts, logger } = this.options;
    if (!content) return false;
    const { waited, busy } = await content.work(page, signal);
    if (waited) await this.settleAgain(signal);
    await content
      .wait(page, { signal, timeoutMs: timeouts.settleMs })
      .catch((error: unknown) => logger.warn("settle failed", { error: String(error) }));
    return busy;
  }

  private async settleAgain(signal: AbortSignal): Promise<void> {
    const { page, settle: options = DEFAULT_SETTLE, timeouts, logger } = this.options;
    await sleep(RENDER_GRACE_MS, undefined, { signal });
    await waitForSettle({ page, options }, { signal, timeoutMs: timeouts.settleMs }).catch(
      (error: unknown) => logger.warn("settle failed", { error: String(error) }),
    );
  }
}
