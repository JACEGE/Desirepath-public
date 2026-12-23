import type { Transition } from "@desirepath/core";
import { type Logger, silentLogger } from "@desirepath/decision";
import type { SqliteGraphStore } from "@desirepath/memory";
import type { AgentDeps } from "../AgentDeps.js";
import type { ValueMask } from "../script/ValueMask.js";
import { maskDeep } from "./maskDeep.js";
import { PrivateStore } from "./PrivateStore.js";
import { placeholderMask, privateDeps, privateLogger } from "./privateDeps.js";

/** Every way out of an agent: what passes here holds the names of the user's variables, not their values. */
export class Privacy {
  readonly logger: Logger;
  private readonly mask: ValueMask;

  constructor(
    private readonly variables: Readonly<Record<string, string>>,
    logger: Logger | undefined,
  ) {
    this.mask = placeholderMask(variables);
    this.logger = privateLogger(this.mask, logger ?? silentLogger);
  }

  goal(text: string): string {
    return this.mask.text(text);
  }

  deps(deps: AgentDeps): AgentDeps {
    return privateDeps(deps, this.variables);
  }

  store(store: SqliteGraphStore): PrivateStore {
    return new PrivateStore(store, this.mask);
  }

  outcome<T extends { reason: string; transitions: readonly Transition[] }>(outcome: T): T {
    return maskDeep(this.mask, outcome);
  }

  /** An unexpected error is often logged by the caller; the original goes when its text holds a value. */
  error(error: unknown): unknown {
    const stack = error instanceof Error ? error.stack : "";
    const holds = this.mask.holds(`${stack}\n${String(error)}`);
    return holds ? new Error(this.mask.text(String(error))) : error;
  }
}
