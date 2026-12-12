import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright";
import { LIMITS } from "./runners/types.js";

export type BrowserSession = {
  page: Page;
  cdpUrl: string;
  close: () => Promise<void>;
};

/**
 * One headless Playwright Chromium with a remote-debugging port, the same for every system:
 * desirepath drives `page` directly, Stagehand attaches over CDP, and the checker reads `page`.
 * A persistent context keeps everything in the default browser context so CDP clients see the tab.
 */
export async function openBrowser(port: number): Promise<BrowserSession> {
  const dir = mkdtempSync(join(tmpdir(), "bench-chromium-"));
  const context = await chromium.launchPersistentContext(dir, {
    headless: true,
    viewport: LIMITS.viewport,
    args: [`--remote-debugging-port=${port}`],
  });
  const page = context.pages()[0] ?? (await context.newPage());
  const version = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()) as {
    webSocketDebuggerUrl: string;
  };
  return {
    page,
    cdpUrl: version.webSocketDebuggerUrl,
    close: async () => {
      await context.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
