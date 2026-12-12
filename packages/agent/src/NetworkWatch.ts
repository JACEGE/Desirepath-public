import type { Page, Request, Response } from "playwright";
import { type Limits, withLimits } from "./abort.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Chromium reports `requestfinished` ~50 ms after the response even for tiny local bodies. Once the
 * headers are in, a request counts as done after this grace (or at `requestfinished` if sooner):
 * the page's own handler runs right after the headers, and the DOM-quiet window covers the rest.
 */
const BODY_GRACE_MS = 10;

/**
 * Tracks in-flight non-GET requests (form posts, API writes) while one action runs, so settling can
 * wait for their responses; the DOM update they trigger comes after the response, not before.
 * GET traffic (polling, images, analytics) is ignored on purpose: it would keep pages "busy" forever.
 */
export class NetworkWatch {
  private readonly pending = new Set<Request>();
  private waiting: (() => void)[] = [];
  private readonly timers = new Set<NodeJS.Timeout>();
  private page: Page | null = null;

  private readonly onStart = (req: Request): void => {
    if (!SAFE_METHODS.has(req.method())) this.pending.add(req);
  };
  private readonly onResponse = (res: Response): void => {
    const req = res.request();
    if (!this.pending.has(req)) return;
    const timer = setTimeout(() => this.onEnd(req), BODY_GRACE_MS);
    this.timers.add(timer);
  };
  private readonly onEnd = (req: Request): void => {
    this.pending.delete(req);
    if (this.pending.size > 0) return;
    for (const wake of this.waiting.splice(0)) wake();
  };

  start(page: Page): void {
    this.page = page;
    page.on("request", this.onStart);
    page.on("response", this.onResponse);
    page.on("requestfinished", this.onEnd);
    page.on("requestfailed", this.onEnd);
  }

  stop(): void {
    const page = this.page;
    this.page = null;
    page?.off("request", this.onStart);
    page?.off("response", this.onResponse);
    page?.off("requestfinished", this.onEnd);
    page?.off("requestfailed", this.onEnd);
    this.pending.clear();
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    for (const wake of this.waiting.splice(0)) wake();
  }

  /** Resolves when no non-GET request is in flight; aborts/times out through `limits`. */
  idle(limits: Limits): Promise<void> {
    if (this.pending.size === 0) return Promise.resolve();
    const done = new Promise<void>((resolve) => this.waiting.push(resolve));
    return withLimits(done, limits, "network idle");
  }
}
