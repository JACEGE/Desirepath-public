import type { Page, Request, Response } from "playwright";
import { type Limits, withLimits } from "./abort.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Chromium reports `requestfinished` ~50 ms after the response even for tiny local bodies. Once the
 * headers are in, a request counts as done after this grace (or at `requestfinished` if sooner):
 * the page's own handler runs right after the headers, and the DOM-quiet window covers the rest.
 */
const BODY_GRACE_MS = 10;

/** What can bring new content; images, styles, beacons and sockets cannot on their own. */
export const LOADING_TYPES: ReadonlySet<string> = new Set(["script", "fetch", "xhr", "document"]);
const POLL_MS = 10;

/**
 * Tracks in-flight non-GET requests (form posts, API writes) while one action runs, so settling can
 * wait for their responses; the DOM update they trigger comes after the response, not before.
 * GET traffic (polling, images, analytics) is ignored on purpose: it would keep pages "busy" forever.
 *
 * Separately, `loads` holds what the action itself started to load (any method), for the settle of
 * a client-side route change: everything until `freeze`, afterwards only scripts (chunks that
 * import further chunks), so that a page's polling is not waited for.
 */
export class NetworkWatch {
  private readonly pending = new Set<Request>();
  private readonly loads = new Set<Request>();
  private frozen = false;
  private waiting: (() => void)[] = [];
  private readonly timers = new Set<NodeJS.Timeout>();
  private page: Page | null = null;

  private readonly onStart = (req: Request): void => {
    if (!SAFE_METHODS.has(req.method())) this.pending.add(req);
    const type = req.resourceType();
    if (this.frozen ? type === "script" : LOADING_TYPES.has(type)) this.loads.add(req);
  };
  private readonly onLoaded = (req: Request): void => {
    this.loads.delete(req);
    this.onEnd(req);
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
    page.on("requestfinished", this.onLoaded);
    page.on("requestfailed", this.onLoaded);
  }

  stop(): void {
    const page = this.page;
    this.page = null;
    page?.off("request", this.onStart);
    page?.off("response", this.onResponse);
    page?.off("requestfinished", this.onLoaded);
    page?.off("requestfailed", this.onLoaded);
    this.pending.clear();
    this.loads.clear();
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    for (const wake of this.waiting.splice(0)) wake();
  }

  /** True while something the action started to load is still on its way. */
  get loading(): boolean {
    return this.loads.size > 0;
  }

  freeze(): void {
    this.frozen = true;
  }

  /** Resolves once nothing was loading for `graceMs` in a row, at the latest after `capMs`. */
  loaded(graceMs: number, capMs: number): Promise<void> {
    return new Promise((resolve) => {
      const started = performance.now();
      let busy = started;
      const tick = setInterval(() => {
        const now = performance.now();
        if (this.loading) busy = now;
        if (this.page && now - busy < graceMs && now - started < capMs) return;
        clearInterval(tick);
        resolve();
      }, POLL_MS);
    });
  }

  /** Resolves when no non-GET request is in flight; aborts/times out through `limits`. */
  idle(limits: Limits): Promise<void> {
    if (this.pending.size === 0) return Promise.resolve();
    const done = new Promise<void>((resolve) => this.waiting.push(resolve));
    return withLimits(done, limits, "network idle");
  }
}
