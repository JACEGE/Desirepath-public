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

export type DomPerceiverOptions = { timeoutMs?: number };

/**
 * Perceives the exposed, enabled interactive elements of the whole document in ONE page.evaluate, plus
 * one per visible child frame in parallel (their locators lead through the frame element)
 * (those outside the viewport carry `status.offscreen`; covered ones and what lies behind a modal are left out). Candidate ids ("c0", "c1", ...)
 * are only valid for the snapshot they came from; each element is also tagged with
 * `data-desirepath-id` (numbered per document) until the next perceive() call.
 */
export class DomPerceiver implements Perceiver {
  private readonly timeoutMs: number;

  constructor(options: DomPerceiverOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async perceive(page: PageHandle, signal: AbortSignal): Promise<Candidate[]> {
    if (signal.aborted) throw new OperationAbortedError("Perception aborted");
    const documents = await this.withLimits(this.documents(page), signal);
    return documents
      .flatMap((doc) => doc.value.map((raw) => ({ raw, doc })))
      .map(({ raw, doc }, i) => toCandidate(raw, doc, `c${i}`));
  }

  /** Raw records of the top document, then of each usable frame. */
  private async documents(page: PageHandle): Promise<FrameDoc<RawCandidate[]>[]> {
    const script = buildPerceptionScript();
    const [top, frames] = await Promise.all([
      page.evaluate(script),
      walkFrames(page, async (frame) => RawCandidatesSchema.parse(await frame.evaluate(script))),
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
