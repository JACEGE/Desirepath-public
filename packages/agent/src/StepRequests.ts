import { setTimeout as sleep } from "node:timers/promises";
import type { Page, Request, Response } from "playwright";
import { LOADING_TYPES } from "./NetworkWatch.js";

/** A request open for so long while the run went on does not belong to what a step waits for. */
const LONG_MS = 5_000;
const POLL_MS = 50;

const addressOf = (req: Request): string => `${req.method()} ${req.url().replace(/[?#].*$/, "")}`;

/**
 * What the last step asked a server for and got no answer to yet. Everything a page asks for on its own
 * (polling, long polls, analytics) is told apart by its address: it is also requested while no step runs,
 * stays open across steps, or was waited for in vain before. Beacons, sockets and event streams never
 * count, and a stream that has begun to answer is answered.
 */
export class StepRequests {
  private page: Page | undefined;
  private inStep = false;
  private readonly open = new Map<Request, number>();
  private readonly background = new Set<string>();

  private readonly onStart = (req: Request): void => {
    if (!LOADING_TYPES.has(req.resourceType())) return;
    const address = addressOf(req);
    if (!this.inStep) this.background.add(address);
    else if (!this.background.has(address)) this.open.set(req, performance.now());
  };
  private readonly onAnswer = (res: Response): void => void this.open.delete(res.request());
  private readonly onEnd = (req: Request): void => void this.open.delete(req);

  watch(page: Page): void {
    if (this.page) return;
    this.page = page;
    page.on("request", this.onStart);
    page.on("response", this.onAnswer);
    page.on("requestfinished", this.onEnd);
    page.on("requestfailed", this.onEnd);
  }

  stop(): void {
    this.page?.off("request", this.onStart);
    this.page?.off("response", this.onAnswer);
    this.page?.off("requestfinished", this.onEnd);
    this.page?.off("requestfailed", this.onEnd);
    this.page = undefined;
    this.open.clear();
  }

  stepStarts(): void {
    this.giveUp(LONG_MS);
    this.open.clear();
    this.inStep = true;
  }

  stepEnds(): void {
    this.inStep = false;
  }

  get unanswered(): boolean {
    return this.open.size > 0;
  }

  /** Something is unanswered that was asked for less than `ms` ago. */
  isRecent(ms: number): boolean {
    const now = performance.now();
    return [...this.open.values()].some((since) => now - since < ms);
  }

  /** Whether everything was answered within `capMs`; what was not is never waited for again. */
  async answered(capMs: number, signal: AbortSignal): Promise<boolean> {
    const end = performance.now() + capMs;
    while (this.unanswered && performance.now() < end) {
      await sleep(POLL_MS, undefined, { signal });
    }
    const all = !this.unanswered;
    this.giveUp(0);
    return all;
  }

  private giveUp(openForMs: number): void {
    const now = performance.now();
    for (const [req, since] of this.open) {
      if (now - since >= openForMs) this.background.add(addressOf(req));
    }
  }
}
