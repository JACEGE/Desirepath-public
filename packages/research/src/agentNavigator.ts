import { Agent, type AgentConfigInput, type AgentDeps } from "@desirepath/agent";
import type { Page } from "playwright";
import { looksBlocked, readPage } from "./pageEvidence.js";
import type { Navigator, Visit } from "./navigator.js";

const LOAD_TIMEOUT_MS = 30_000;

export type AgentNavigatorOptions = {
  /** The only page used; popups are closed. Its context should be guarded (guardContext). */
  page: Page;
  deps: Omit<AgentDeps, "confirm">;
  config?: AgentConfigInput;
};

/** desirepath itself as the navigator. Every irreversible action is denied. */
export class AgentNavigator implements Navigator {
  constructor(private readonly options: AgentNavigatorOptions) {
    const { page } = options;
    page.context().on("page", (other) => {
      if (other !== page) void other.close().catch(() => undefined);
    });
  }

  async visit(request: { url: string; goal?: string; signal: AbortSignal }): Promise<Visit> {
    const { page } = this.options;
    request.signal.throwIfAborted();
    const response = await page.goto(request.url, {
      waitUntil: "domcontentloaded",
      timeout: LOAD_TIMEOUT_MS,
    });
    await this.settle();
    const loaded = await this.read(response?.status() ?? 200, true, "loaded");
    if (loaded.blocked || request.goal === undefined) return loaded;
    const agent = new Agent(page, this.options.config ?? {}, {
      ...this.options.deps,
      confirm: async () => false,
    });
    try {
      const result = await agent.run(request.goal, { signal: request.signal });
      await this.settle();
      const visit = await this.read(200, result.success, result.reason);
      return result.humanCheck ? { ...visit, blocked: true, reason: result.reason } : visit;
    } finally {
      agent.close();
    }
  }

  /** Shops render prices late; wait for the network to calm down, but not for long. */
  private async settle(): Promise<void> {
    await this.options.page
      .waitForLoadState("networkidle", { timeout: 5_000 })
      .catch(() => undefined);
  }

  private async read(status: number, success: boolean, reason: string): Promise<Visit> {
    const { links, ...page } = await readPage(this.options.page);
    const blocked = looksBlocked(status, page);
    return {
      page,
      links,
      success: success && !blocked,
      reason: blocked ? `blocked (HTTP ${status})` : reason,
      blocked,
    };
  }
}
