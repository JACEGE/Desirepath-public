import { setTimeout as sleep } from "node:timers/promises";
import type { Page } from "playwright";
import type { AskedAhead, PlanRequest, PlanResult, Planner } from "@desirepath/core";
import { DomPerceiver } from "@desirepath/perception";
import type { ValueMask } from "./script/ValueMask.js";
import { type Observation, StateObserver } from "./StateObserver.js";

/** A page that is whole sooner leaves nothing to gain. */
const STILL_LOADING_MS = 150;
/** About as long as the planner thinks. A page uses this time to finish: it attaches scripts, takes back a message. */
const FINISHING_MS = 800;

/** The browser follows it without any script of the page. */
const IS_PLAIN_LINK = new Function(
  "el",
  `const [there, here] = [el.href ?? "", location.href].map((address) => String(address).split("#")[0]);
  return el.tagName === "A" && /^https?:/.test(there) && there !== here;`,
) as (el: unknown) => unknown;

/**
 * Asks for the next plan while the page a step led to still loads. Nothing is done early: the answer only
 * counts if the whole page asks the same question, and only a plain link is followed at once then. Before
 * anything else the page gets the time it would have had while the planner thinks.
 */
export class EarlyQuestion {
  private asked: AskedAhead | undefined;
  private stop = new AbortController();
  private isPointless = false;
  private wholeAt = 0;
  private unwatch: () => void = () => undefined;
  /** Leaves no trace, neither in the page nor in what the run remembers of its pages. */
  private readonly observer: StateObserver;

  constructor(
    private readonly page: Page,
    private readonly planner: Planner,
    mask: ValueMask,
  ) {
    this.observer = new StateObserver(page, new DomPerceiver({ silent: true }), { mask });
  }

  /** `question` = what will be asked about the page the step leads to. */
  watch(question: (seen: Observation) => Promise<PlanRequest>, signal: AbortSignal): void {
    this.drop();
    const { page, planner, observer } = this;
    if (this.isPointless || !planner.ahead) return;
    const stop = new AbortController();
    this.stop = stop;
    const either = AbortSignal.any([signal, stop.signal]);
    let isWatched = true;
    let timer: NodeJS.Timeout | undefined;
    const ask = async () => {
      const request = await question(await observer.observe(either));
      if (isWatched) this.asked = planner.ahead?.(request, either);
    };
    const onNewPage = () => {
      clearTimeout(timer);
      if (this.asked) this.giveUp();
      else timer = setTimeout(() => void ask().catch(() => undefined), STILL_LOADING_MS);
    };
    page.on("domcontentloaded", onNewPage);
    this.unwatch = () => {
      isWatched = false;
      clearTimeout(timer);
      page.off("domcontentloaded", onNewPage);
    };
  }

  /** The page is whole: what was not asked by now can as well be asked about the whole page. */
  settled(): void {
    this.unwatch();
    this.wholeAt = performance.now();
  }

  /** The plan for this request, which may have been asked for already. */
  async plan(request: PlanRequest, signal: AbortSignal): Promise<PlanResult> {
    const { asked } = this;
    this.asked = undefined;
    const early = await asked?.(request)?.catch(() => undefined);
    if (!early) {
      if (asked) this.giveUp();
      return this.planner.plan(request, signal);
    }
    const left = this.wholeAt + FINISHING_MS - performance.now();
    if (left > 0 && !(await this.beginsWithLink(early, request))) {
      await sleep(left, undefined, { signal });
    }
    return early;
  }

  private async beginsWithLink({ steps: [first] }: PlanResult, { candidates }: PlanRequest) {
    const found = candidates.find((c) => c.id === first?.candidateId);
    if (!found) return false;
    const link = this.page.locator(found.locator).first();
    return (await link.evaluate(IS_PLAIN_LINK).catch(() => false)) === true;
  }

  private giveUp(): void {
    this.isPointless = true;
    this.drop();
  }

  drop(): void {
    this.unwatch();
    this.stop.abort();
    this.asked = undefined;
  }
}
