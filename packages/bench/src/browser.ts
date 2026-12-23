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
 * `extensions` (Stagehand v4 only) takes the full Chromium build and lets Stagehand load its extension
 * over CDP; the headless shell the others use cannot run extensions.
 */
export async function openBrowser(
  port: number,
  { extensions = false }: { extensions?: boolean } = {},
): Promise<BrowserSession> {
  const dir = mkdtempSync(join(tmpdir(), "bench-chromium-"));
  const context = await chromium.launchPersistentContext(dir, {
    headless: true,
    viewport: LIMITS.viewport,
    args: [
      `--remote-debugging-port=${port}`,
      // The extension loads over CDP and connects back to it (both flags as in Stagehand's own launcher).
      ...(extensions ? ["--enable-unsafe-extension-debugging", "--remote-allow-origins=*"] : []),
    ],
    ...(extensions ? { channel: "chromium", ignoreDefaultArgs: ["--disable-extensions"] } : {}),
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
