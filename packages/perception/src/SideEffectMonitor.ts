import type { Page, Request } from "playwright";
import {
  cookieDigest,
  installSubmitListener,
  readSubmitCount,
  snapshotStorage,
  storageDiffers,
  type StorageSnapshot,
} from "./pageProbes.js";

export type SideEffectReport = {
  /** "METHOD url" of every request that was not GET/HEAD/OPTIONS during the step. */
  nonGetRequests: string[];
  cookiesChanged: boolean;
  storageChanged: boolean;
  formSubmitted: boolean;
  /** True if any of the above happened. */
  sideEffect: boolean;
};

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Per-step side-effect monitor: start(page) before the action, stop() after it.
 * Detects non-GET requests, cookie changes (context.cookies diff), localStorage/sessionStorage
 * changes (same-origin diff), and form submits (capture-phase listener on document, plus non-GET
 * navigations for submits that unload the page). Cookies only persist over http(s), not file://.
 */
export class SideEffectMonitor {
  private page: Page | null = null;
  private requests: string[] = [];
  private navigationPost = false;
  private cookiesBefore = "";
  private storageBefore: StorageSnapshot | null = null;
  private readonly onRequest = (req: Request): void => {
    if (SAFE_METHODS.has(req.method())) return;
    this.requests.push(`${req.method()} ${req.url()}`);
    if (req.isNavigationRequest()) this.navigationPost = true;
  };

  async start(page: Page): Promise<void> {
    if (this.page) throw new Error("SideEffectMonitor already started");
    this.page = page;
    this.requests = [];
    this.navigationPost = false;
    page.on("request", this.onRequest);
    [this.cookiesBefore, this.storageBefore] = await Promise.all([
      cookieDigest(page.context()),
      snapshotStorage(page),
      installSubmitListener(page),
    ]).then(([cookies, storage]) => [cookies, storage] as const);
  }

  async stop(): Promise<SideEffectReport> {
    const page = this.page;
    if (!page) throw new Error("SideEffectMonitor not started");
    this.page = null;
    page.off("request", this.onRequest);
    const [cookies, storage, submits] = await Promise.all([
      cookieDigest(page.context()),
      snapshotStorage(page),
      readSubmitCount(page),
    ]);
    const cookiesChanged = cookies !== this.cookiesBefore;
    const storageChanged = storageDiffers(this.storageBefore, storage);
    const formSubmitted = submits > 0 || this.navigationPost;
    const nonGetRequests = this.requests;
    return {
      nonGetRequests,
      cookiesChanged,
      storageChanged,
      formSubmitted,
      sideEffect: nonGetRequests.length > 0 || cookiesChanged || storageChanged || formSubmitted,
    };
  }
}
