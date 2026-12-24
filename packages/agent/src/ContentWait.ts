import type { Page } from "playwright";
import { type Limits, withLimits } from "./abort.js";
import { IS_AT_WORK, REMEMBER_PAGE, awaitContent, awaitWork } from "./pageWaits.js";
import { StepRequests } from "./StepRequests.js";

/** Longest wait for the content of one page. */
const CONTENT_MS = 3_000;
/** Longest wait while the page itself says that it is at work on the step. */
const WORK_MS = 20_000;
/** Longest wait for the answer to a request of the step, when the page shows nothing about it. */
const ANSWER_MS = 10_000;
/** After so many waits for nothing the signs mean something else on this site. */
const MAX_IN_VAIN = 2;

/**
 * All waiting for something that comes late: a page that has not built its content yet (a model asked
 * then only sees the navigation) and a step whose effect takes its time. A complete, idle page costs one
 * look; what is waited for in vain is limited for the whole run. Shared by the run's actors.
 */
export class ContentWait {
  private inVain = 0;
  /** Zero after the first wait for nothing: the page's word that it is at work is not believed again. */
  private workMs = WORK_MS;
  private answerMs = ANSWER_MS;

  constructor(private readonly requests = new StepRequests()) {}

  /** From here on what the page asks for on its own is noted. */
  start(page: Page): void {
    this.requests.watch(page);
  }

  stop(): void {
    this.requests.stop();
  }

  /** Before an action: what the page shows now, to tell afterwards what came with the action. */
  async remember(page: Page): Promise<void> {
    this.requests.stepStarts();
    await page.evaluate(REMEMBER_PAGE).catch(() => undefined);
  }

  async wait(page: Page, limits: Limits): Promise<void> {
    if (this.inVain < MAX_IN_VAIN) await withLimits(this.content(page), limits, "content");
  }

  /** After an action: waits while the page is at work on it. `busy` = it still is. */
  async work(page: Page, signal: AbortSignal): Promise<{ waited: boolean; busy: boolean }> {
    const look = page.evaluate(awaitWork(this.workMs)).catch(() => "over");
    const said = await withLimits(look, { signal, timeoutMs: WORK_MS + CONTENT_MS }, "work");
    this.requests.stepEnds();
    if (said === "late") this.waitedInVain();
    return { waited: said === "over", busy: said === "late" };
  }

  /** After an action without effect so far: waits for the answers to what it asked for. */
  async answer(signal: AbortSignal): Promise<"none" | "came" | "late"> {
    if (!this.requests.unanswered) return "none";
    if (await this.requests.answered(this.answerMs, signal)) return "came";
    this.answerMs = 0;
    return "late";
  }

  /** Whether something of the last step is still going on, as far as this site's signs can be believed. */
  async isAtWork(page: Page): Promise<boolean> {
    if (this.requests.isRecent(ANSWER_MS)) return true;
    if (this.workMs === 0) return false;
    return (await page.evaluate(IS_AT_WORK).catch(() => true)) === true;
  }

  private async content(page: Page): Promise<void> {
    const end = performance.now() + CONTENT_MS;
    for (;;) {
      const left = end - performance.now();
      if (left <= 0) break;
      const said = await page.evaluate(awaitContent(left)).catch(() => undefined);
      if (said === "none" || said === "over") return;
      if (said === "late" || page.isClosed()) break;
      // Undefined: the document was replaced meanwhile, so the new one is looked at.
      await page.waitForLoadState("domcontentloaded", { timeout: left }).catch(() => undefined);
    }
    this.waitedInVain();
  }

  private waitedInVain(): void {
    this.inVain += 1;
    this.workMs = 0;
  }
}
