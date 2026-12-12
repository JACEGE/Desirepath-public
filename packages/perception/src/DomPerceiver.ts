import {
  CandidateSchema,
  OperationAbortedError,
  type Candidate,
  type PageHandle,
  type Perceiver,
} from "@desirepath/core";
import { locatorFor } from "./locatorFor.js";
import { buildPerceptionScript } from "./perceptionScript.js";
import { RawCandidatesSchema } from "./rawCandidate.js";

const DEFAULT_TIMEOUT_MS = 5000;

export type DomPerceiverOptions = { timeoutMs?: number };

/**
 * Perceives the exposed, enabled interactive elements of the whole document in ONE page.evaluate
 * (those outside the viewport carry `status.offscreen`; covered ones and what lies behind a modal are left out). Candidate ids ("c0", "c1", ...)
 * are only valid for the snapshot they came from; the element is also tagged with
 * `data-desirepath-id="<id>"` until the next perceive() call.
 */
export class DomPerceiver implements Perceiver {
  private readonly timeoutMs: number;

  constructor(options: DomPerceiverOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async perceive(page: PageHandle, signal: AbortSignal): Promise<Candidate[]> {
    if (signal.aborted) throw new OperationAbortedError("Perception aborted");
    const raw = await this.withLimits(page.evaluate(buildPerceptionScript()), signal);
    return RawCandidatesSchema.parse(raw).map((r) =>
      CandidateSchema.parse({
        id: r.id,
        role: r.role,
        name: r.name,
        actions: r.actions,
        box: r.box,
        source: "dom",
        locator: locatorFor(r),
        status: r.status,
        context: r.context,
        landmark: r.landmark,
        form: r.form,
      }),
    );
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
