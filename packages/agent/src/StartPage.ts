import type { CDPSession, Page } from "playwright";
import { z } from "zod";
import { pageText } from "./pageText.js";

const HistorySchema = z.object({
  currentIndex: z.number(),
  entries: z.array(z.object({ url: z.string(), title: z.string() })),
});
type History = z.infer<typeof HistorySchema>;

const MAX_NAME = 80;

/**
 * The page a run began on, as a place in the tab's history. What lies before it belongs to whoever opened
 * the page: going there leaves the task. A form that keeps one address has nothing to go back to, one that
 * adds an entry per step does.
 */
export class StartPage {
  private tab: CDPSession | undefined;
  private start: History | undefined;

  constructor(private readonly page: Page) {}

  get session(): CDPSession | undefined {
    return this.tab;
  }

  async remember(): Promise<void> {
    this.tab = await this.page
      .context()
      .newCDPSession(this.page)
      .catch(() => undefined);
    this.start = await this.history();
  }

  async forget(): Promise<void> {
    await this.tab?.detach().catch(() => undefined);
    this.tab = undefined;
  }

  /** Why the browser's back button must not be used now; undefined when it leads to a page of this run. */
  async refusal(): Promise<string | undefined> {
    const now = await this.history();
    if (!this.start || !now || now.currentIndex > this.start.currentIndex) return undefined;
    const { url = "", title = "" } = this.start.entries[this.start.currentIndex] ?? {};
    const began = pageText(title || url, MAX_NAME);
    return `there is no earlier page in the browser, this run began on ${began}`;
  }

  /** Undefined in a browser that does not tell (only Chromium does). */
  private async history(): Promise<History | undefined> {
    const raw = await this.tab?.send("Page.getNavigationHistory").catch(() => undefined);
    return raw && HistorySchema.parse(raw);
  }
}
