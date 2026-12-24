import { type Browser, chromium, type Page } from "playwright";

const READ_MS = 5_000;

type Role = Parameters<Page["getByRole"]>[0];

const wordsOf = (text: string): Set<string> =>
  new Set(text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu));

const exactly = (name: string): RegExp =>
  new RegExp(
    `^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")}\\s*$`,
    "i",
  );

export class PlainReader {
  private constructor(
    private readonly browser: Browser,
    private readonly page: Page,
  ) {}

  static async open(): Promise<PlainReader> {
    const browser = await chromium.launch();
    const context = await browser.newContext({ javaScriptEnabled: false });
    await context.route("**/*", (route) => route.abort());
    return new PlainReader(browser, await context.newPage());
  }

  async read(html: string): Promise<boolean> {
    const loading = { waitUntil: "domcontentloaded", timeout: READ_MS } as const;
    return this.page.setContent(html, loading).then(
      () => true,
      () => false,
    );
  }

  async holds({ role, name }: { role: string; name: string }): Promise<boolean> {
    if (name.trim() === "") return false;
    const called = exactly(name);
    const found =
      role === "generic"
        ? this.page.getByText(called)
        : this.page.getByRole(role as Role, { name: called });
    return (await found.count()) > 0;
  }

  async shareOf(text: string): Promise<number> {
    const wanted = wordsOf(text);
    if (wanted.size === 0) return 0;
    const shown = wordsOf(await this.page.locator("body").innerText({ timeout: READ_MS }));
    return [...wanted].filter((word) => shown.has(word)).length / wanted.size;
  }

  close(): Promise<void> {
    return this.browser.close();
  }
}
