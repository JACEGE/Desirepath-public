import type { StateFingerprint } from "./state.js";

export type AgentErrorCode =
  | "NO_ROUTE"
  | "REPLAY_MISMATCH"
  | "ELEMENT_NOT_FOUND"
  | "IRREVERSIBLE_ACTION"
  | "ABORTED";

export abstract class AgentError extends Error {
  abstract readonly code: AgentErrorCode;

  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class NoRouteError extends AgentError {
  readonly code = "NO_ROUTE";
  constructor(
    readonly from: StateFingerprint,
    readonly goal: string,
  ) {
    super(`No route from ${from.origin}#${from.hash} for goal "${goal}"`);
  }
}

export class ReplayMismatchError extends AgentError {
  readonly code = "REPLAY_MISMATCH";
  constructor(
    readonly expected: StateFingerprint,
    readonly actual: StateFingerprint,
  ) {
    super(`Replay mismatch: expected ${expected.hash}, got ${actual.hash}`);
  }
}

export class ElementNotFoundError extends AgentError {
  readonly code = "ELEMENT_NOT_FOUND";
  constructor(
    readonly locator: string,
    options?: { cause?: unknown },
  ) {
    super(`Element not found: ${locator}`, options);
  }
}

export class IrreversibleActionError extends AgentError {
  readonly code = "IRREVERSIBLE_ACTION";
  constructor(readonly description: string) {
    super(`Irreversible action requires confirmation: ${description}`);
  }
}

export class OperationAbortedError extends AgentError {
  readonly code = "ABORTED";
  constructor(reason = "Operation aborted", options?: { cause?: unknown }) {
    super(reason, options);
  }
}

export function isAgentError(value: unknown): value is AgentError {
  return value instanceof AgentError;
}
