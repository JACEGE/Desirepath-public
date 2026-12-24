import type { Candidate, Planner, PlanRequest, PlanResult } from "@desirepath/core";
import type { Page, Request, Response } from "playwright";
import type { DesirepathSetup } from "../runners/runDesirepath.js";
import type { AheadCall, PlainHtml } from "./aheadCall.js";
import { PlainReader } from "./PlainReader.js";

type Arrival = { url: string; atMs: number; request: Request; html: Promise<string | undefined> };
type Asked = { request: PlanRequest; result: PlanResult; askedMs: number; toldMs: number };

function fetchMsOf(request: Request): number {
  let ms = 0;
  for (let hop: Request | null = request; hop; hop = hop.redirectedFrom()) {
    ms += Math.max(0, hop.timing().responseEnd);
  }
  return Math.round(ms);
}

function neededBy({ request, result }: Asked): Candidate[] {
  const ids = new Set(result.steps.map((step) => step.candidateId));
  return request.candidates.filter((candidate) => ids.has(candidate.id));
}

export class AheadWatch {
  private readonly started = performance.now();
  private readonly startUrl: string;
  private readonly arrivals: Arrival[] = [];
  private readonly asked: Asked[] = [];

  constructor(private readonly page: Page) {
    this.startUrl = page.url().replace(/#.*$/, "");
    page.on("response", this.note);
  }

  over(setup: DesirepathSetup): DesirepathSetup {
    const { defaults } = setup;
    const { planner } = defaults.deps;
    if (!planner) return setup;
    const deps = { ...defaults.deps, planner: this.listening(planner) };
    return { ...setup, defaults: { ...defaults, deps } };
  }

  async calls(): Promise<AheadCall[]> {
    this.page.off("response", this.note);
    const inOrder = this.asked.toSorted((a, b) => a.askedMs - b.askedMs);
    const reader = await PlainReader.open();
    try {
      const calls: AheadCall[] = [];
      for (const [i, asked] of inOrder.slice(1).entries()) {
        const before = inOrder[i];
        if (before) calls.push(await this.describe(before, asked, reader));
      }
      return calls;
    } finally {
      await reader.close();
    }
  }

  private readonly note = (response: Response): void => {
    const request = response.request();
    const isPage = request.isNavigationRequest() && response.frame() === this.page.mainFrame();
    const isRedirect = response.status() >= 300 && response.status() < 400;
    if (!isPage || isRedirect) return;
    const html = response.text().catch(() => undefined);
    this.arrivals.push({ url: response.url(), atMs: this.now(), request, html });
  };

  private listening(planner: Planner): Planner {
    return {
      plan: async (request, signal) => {
        const askedMs = this.now();
        const result = await planner.plan(request, signal);
        this.asked.push({ request, result, askedMs, toldMs: this.now() });
        return result;
      },
    };
  }

  private now(): number {
    return Math.round(performance.now() - this.started);
  }

  private async describe(before: Asked, asked: Asked, reader: PlainReader): Promise<AheadCall> {
    const { askedMs, toldMs } = asked;
    const at = this.arrivals.findLastIndex(({ atMs }) => atMs < askedMs && atMs >= before.askedMs);
    const arrival = this.arrivals[at];
    const way = this.wayTo(arrival, before, asked);
    const html = way === "link" ? await this.compare(arrival, asked, reader) : undefined;
    return {
      way,
      asks: asked.result.done ? "verdict" : "steps",
      seenMs: Math.max(this.arrivals[at - 1]?.atMs ?? 0, before.askedMs),
      toldMs: before.toldMs,
      askedMs,
      planMs: toldMs - askedMs,
      ...(html ? { html } : {}),
    };
  }

  private wayTo(arrival: Arrival | undefined, before: Asked, asked: Asked): AheadCall["way"] {
    if (!arrival) return before.request.page.url === asked.request.page.url ? "same" : "script";
    const earlier = this.arrivals.slice(0, this.arrivals.indexOf(arrival)).map(({ url }) => url);
    if ([this.startUrl, ...earlier].includes(arrival.url)) return "known";
    const last = asked.request.history.findLast((entry) => entry.outcome !== "failed");
    return last?.kind === "click" && last.role === "link" ? "link" : "other";
  }

  private async compare(
    arrival: Arrival | undefined,
    asked: Asked,
    reader: PlainReader,
  ): Promise<PlainHtml | undefined> {
    const html = await arrival?.html;
    if (!arrival || html === undefined || !(await reader.read(html))) return undefined;
    const needed = neededBy(asked);
    const held = await Promise.all(needed.map((candidate) => reader.holds(candidate)));
    const first = needed.findIndex(({ id }) => id === asked.result.steps[0]?.candidateId);
    return {
      fetchMs: fetchMsOf(arrival.request),
      needed: needed.length,
      held: held.filter(Boolean).length,
      hasFirst: held[first] ?? false,
      wordsShown: await reader.shareOf(asked.request.page.text),
    };
  }
}
