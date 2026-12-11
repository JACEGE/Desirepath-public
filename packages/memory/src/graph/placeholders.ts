import type { Transition } from "@desirepath/core";

const PLACEHOLDER = /^%[A-Za-z][A-Za-z0-9_]*%$/;

export class LiteralValueError extends Error {
  constructor(readonly actionKind: string) {
    super(
      `Refusing to store a literal ${actionKind} value in the graph; use a placeholder like "%email%"`,
    );
    this.name = "LiteralValueError";
  }
}

export function isPlaceholder(value: string): boolean {
  return PLACEHOLDER.test(value);
}

/**
 * Policy: the graph never stores real values (credentials, PII). A transition
 * whose action has a `value` that is not a `%name%` placeholder is REJECTED
 * (throws LiteralValueError) rather than silently redacted, so the bug in the
 * recorder surfaces instead of poisoning replays with a bogus variable name.
 * Callers (recorder) must catch: a failed store never aborts a run.
 */
export function assertPlaceholderOnly(t: Transition): void {
  const { action } = t;
  if ("value" in action && action.value !== undefined && !isPlaceholder(action.value)) {
    throw new LiteralValueError(action.kind);
  }
}
