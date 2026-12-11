import { OperationAbortedError } from "@desirepath/core";

export type Limits = { signal: AbortSignal; timeoutMs: number };

/** Rejects with OperationAbortedError when the signal fires or the timeout elapses. */
export function withLimits<T>(work: Promise<T>, limits: Limits, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (limits.signal.aborted) {
      reject(new OperationAbortedError(`${label} aborted`));
      return;
    }
    const onAbort = () => reject(new OperationAbortedError(`${label} aborted`));
    const timer = setTimeout(
      () => reject(new OperationAbortedError(`${label} timed out after ${limits.timeoutMs}ms`)),
      limits.timeoutMs,
    );
    limits.signal.addEventListener("abort", onAbort, { once: true });
    work.then(resolve, reject).finally(() => {
      clearTimeout(timer);
      limits.signal.removeEventListener("abort", onAbort);
    });
  });
}
