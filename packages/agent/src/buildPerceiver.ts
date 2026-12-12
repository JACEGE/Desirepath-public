import { DomPerceiver } from "@desirepath/perception";
import type { Perceiver } from "@desirepath/core";
import type { AgentDeps } from "./AgentDeps.js";
import type { AgentConfig } from "./config.js";
import type { Augmenting } from "./StateObserver.js";
import { FallbackPerceiver } from "./vision/index.js";

/** The agent's perceiver: injected, else DOM; with a vision session, DOM-less pages fall back to vision. */
export function buildPerceiver(config: AgentConfig, deps: AgentDeps): Perceiver & Augmenting {
  const dom = deps.perceiver ?? new DomPerceiver({ timeoutMs: config.timeouts.perceiveMs });
  return deps.vision ? new FallbackPerceiver(dom, deps.vision, config.hybrid) : dom;
}
