import { setTimeout as sleep } from "node:timers/promises";
import type { Page } from "playwright";
import { containsWords } from "@desirepath/decision";
import { EVIDENCE_TEXT_CAP } from "@desirepath/perception";
import type { ContentWait } from "./ContentWait.js";
import { pageChanged } from "./pageChange.js";
import type { ValueMask } from "./script/ValueMask.js";
import type { Observation, StateObserver } from "./StateObserver.js";

/** Longest wait a plan can ask for. */
const CAP_MS = 20_000;
/** Without any sign of work: how long a page may stay as it is before nothing more is expected of it. */
const IDLE_MS = 8_000;
/** The same for a planned text that may only be a guess, the first time it is waited for on a page. */
const GUESS_MS = 2_000;
/** The same once the page changed: what came is then probably not worded as the plan guessed. */
const CHANGED_MS = 2_000;
/** Without a text to wait for, a page that was quiet for so long has settled. */
const SETTLED_MS = 500;
const LOOK_MS = 250;

/** Scripts without spaces between words: there a part of a run of letters may be the whole text. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
const LETTER = /[\p{L}\p{N}]/u;

/** `why` = it did not come, in words the planner may read;
 * `first` = nothing was waited for on this page before. */
export type Waited = {
  to: Observation;
  came: boolean;
  why?: string;
  durationMs: number;
  first?: boolean;
};

/** Waiting as a step of its own, planned or replayed: for a text, an element's name, or a quiet page. */
export class PageWait {
  /** Per page the texts that were waited for already. */
  private readonly planned = new Map<string, Set<string | undefined>>();

  constructor(
    private readonly parts: {
      page: Page;
      observer: Pick<StateObserver, "observe">;
      content: Pick<ContentWait, "isAtWork">;
      mask: ValueMask;
    },
  ) {}

  /** A wait the planner wants: soon given up where nothing goes on, unless it is planned there again. */
  async untilPlanned(
    text: string | undefined,
    from: Observation,
    signal: AbortSignal,
  ): Promise<Waited> {
    const page = `${from.url}|${from.state.hash}`;
    const earlier = this.planned.get(page) ?? new Set();
    const idleMs = earlier.has(text) ? IDLE_MS : GUESS_MS;
    const first = earlier.size === 0;
    this.planned.set(page, earlier.add(text));
    return { ...(await this.until(text, from, signal, idleMs)), first };
  }

  /** `text` has names in place of variables' values, as models see the page and the graph stores it. */
  async until(
    text: string | undefined,
    from: Observation,
    signal: AbortSignal,
    idleMs = IDLE_MS,
  ): Promise<Waited> {
    const { observer, content, page } = this.parts;
    const started = performance.now();
    let last = from;
    let still = started;
    for (;;) {
      const to = await observer.observe(signal);
      const now = performance.now();
      if (pageChanged(last, to) || (await content.isAtWork(page))) still = now;
      last = to;
      const changed = pageChanged(from, to);
      const came = await this.hasCome(to, text, now - still);
      const durationMs = Math.round(performance.now() - started);
      if (came) return { to, came, durationMs };
      if (now - still >= (changed ? CHANGED_MS : idleMs) || now - started >= CAP_MS) {
        const why = `it did not come within ${Math.round(durationMs / 1000)} s`;
        return { to, came, why: changed ? `${why}, but the page changed` : why, durationMs };
      }
      await sleep(LOOK_MS, undefined, { signal });
    }
  }

  private async hasCome(to: Observation, text: string | undefined, stillMs: number) {
    return text === undefined ? stillMs >= SETTLED_MS : this.shows(to, text);
  }

  private async shows({ page, candidates }: Observation, text: string): Promise<boolean> {
    const said = page?.text ?? "";
    if (this.holds(said, text) || candidates.some((c) => this.holds(c.name, text))) return true;
    if (said.length < EVIDENCE_TEXT_CAP) return false;
    const whole: unknown = await this.parts.page
      .evaluate("document.body?.innerText")
      .catch(() => undefined);
    return typeof whole === "string" && this.holds(whole, text);
  }

  private holds(shown: string, text: string): boolean {
    const { mask } = this.parts;
    const [said, wanted] = [mask.text(shown), mask.text(text)];
    return UNSPACED.test(wanted) || !LETTER.test(wanted)
      ? said.toLowerCase().includes(wanted.toLowerCase())
      : containsWords(said, wanted);
  }
}
