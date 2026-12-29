import {
  OperationAbortedError,
  type Candidate,
  type PageHandle,
  type Perceiver,
} from "@desirepath/core";
import { toCandidate } from "./domCandidates.js";
import { type FrameDoc, walkFrames } from "./frames.js";
import { buildPerceptionScript } from "./perceptionScript.js";
import { type RawCandidate, RawCandidatesSchema } from "./rawCandidate.js";

const DEFAULT_TIMEOUT_MS = 5000;

/** Counts document evaluations of this process, across all perceivers. */
let evaluations = 0;

export type DomPerceiverOptions = {
  timeoutMs?: number;
  /** Writes nothing into the page. The ids it gives are not found there. */
  silent?: boolean;
};

/**
 * Perceives the exposed, enabled interactive elements of the whole document in ONE page.evaluate, plus
 * one per visible child frame in parallel (their locators lead through the frame element)
 * (those outside the viewport carry `status.offscreen`; covered ones and what lies behind a modal are left out). Candidate ids are unique
 * across snapshots and frames; each element is tagged with its id (see tagged.ts) until the next perceive().
 */
export class DomPerceiver implements Perceiver {
  private readonly timeoutMs: number;
  private readonly tags: boolean;

  constructor({ timeoutMs = DEFAULT_TIMEOUT_MS, silent = false }: DomPerceiverOptions = {}) {
    this.timeoutMs = timeoutMs;
    this.tags = !silent;
  }

  async perceive(page: PageHandle, signal: AbortSignal): Promise<Candidate[]> {
    if (signal.aborted) throw new OperationAbortedError("Perception aborted");
    const documents = await this.withLimits(this.documents(page), signal);
    return documents
      .flatMap((doc) => doc.value.map((raw) => ({ raw, doc })))
      .map(({ raw, doc }) => toCandidate(raw, doc));
  }

  /** Raw records of the top document, then of each usable frame. */
  private async documents(page: PageHandle): Promise<FrameDoc<RawCandidate[]>[]> {
    const script = () => buildPerceptionScript(++evaluations, this.tags);
    const [top, frames] = await Promise.all([
      page.evaluate(script()),
      walkFrames(page, async (frame) => RawCandidatesSchema.parse(await frame.evaluate(script()))),
    ]);
    const main = {
      prefix: "",
      x: 0,
      y: 0,
      offscreen: false,
      value: RawCandidatesSchema.parse(top),
    };
    return [main, ...frames];
  }

  private withLimits<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const onAbort = () => reject(new OperationAbortedError("Perception aborted"));
      const timer = setTimeout(
        () => reject(new OperationAbortedError(`Perception timed out after ${this.timeoutMs}ms`)),
        this.timeoutMs,
      );
      signal.addEventListener("abort", onAbort, { once: true });
      work.then(resolve, reject).finally(() => {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
      });
    });
  }
}
