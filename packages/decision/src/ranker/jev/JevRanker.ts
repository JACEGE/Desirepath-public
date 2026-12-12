import type { Candidate, Goal, Ranker } from "@desirepath/core";
import { type Logger, silentLogger } from "../../logger.js";
import { statusLabels } from "../../llm/historyText.js";
import { JevClient } from "./JevClient.js";
import { JevError } from "./JevError.js";
import { prefilter } from "./prefilter.js";
import { MAX_CRITERIA, type JevRequest } from "./schemas.js";

/** Criterion key meaning "no candidate fits". Candidates with this id are not scored. */
export const NONE_OPTION = "__none__";

const INSTRUCTIONS =
  "A browser agent pursues the given goal. Choose the page element whose action best advances " +
  `the goal. If none of the elements fits, choose "${NONE_OPTION}".`;

export type JevRankerOptions = {
  client: JevClient;
  model?: string;
  /** Offer the none option so probabilities are honest (default true). */
  includeNone?: boolean;
  /** Short page context (url/title) added to the state. */
  pageContext?: () => string | undefined;
  logger?: Logger;
};

export function describeCandidate(c: Candidate): string {
  const name = c.name.replace(/\s+/g, " ").trim().slice(0, 80);
  const flags = statusLabels(c.status);
  const suffix = flags.length > 0 ? ` (${flags.join(",")})` : "";
  const inside = c.context ? ` in "${c.context.slice(0, 80)}"` : "";
  return `${c.role} "${name}" [${c.actions.join(",")}]${suffix}${inside}`;
}

/**
 * Rung-2 Ranker backed by Jev (System One). One choice question: criteria = candidate id ->
 * short description. The none option is excluded from the returned map, so the map sums to
 * less than 1 when Jev leans towards "none" (RankerDecisionModel reads that as none-mass).
 * More than 255 criteria are not allowed by the API: candidates are pre-filtered by goal-word
 * overlap to 254 (+ none); dropped candidates are absent from the map (probability 0).
 * Errors are thrown as JevError; the cascade falls through to the LLM.
 */
export class JevRanker implements Ranker {
  private readonly client: JevClient;
  private readonly logger: Logger;

  constructor(private readonly options: JevRankerOptions) {
    this.client = options.client;
    this.logger = options.logger ?? silentLogger;
  }

  async score(goal: Goal, candidates: Candidate[]): Promise<Map<string, number>> {
    const none = this.options.includeNone ?? true;
    const usable = candidates.filter((c) => c.id !== NONE_OPTION);
    const shown = prefilter(goal, usable, none ? MAX_CRITERIA - 1 : MAX_CRITERIA);
    if (shown.length < usable.length) {
      this.logger.warn("jev ranker pre-filtered candidates", {
        from: usable.length,
        to: shown.length,
      });
    }
    const scores = new Map<string, number>();
    if (shown.length === 0) return scores;
    const res = await this.client.systemOne(this.request(goal, shown, none));
    const answer = res.answers["pick"];
    if (!answer) throw new JevError("response", 'Jev response lacks answer "pick"');
    for (const c of shown) scores.set(c.id, answer.probabilities[c.id] ?? 0);
    return scores;
  }

  private request(goal: Goal, shown: readonly Candidate[], none: boolean): JevRequest {
    const criteria: Record<string, string | null> = {};
    for (const c of shown) criteria[c.id] = describeCandidate(c);
    if (none) criteria[NONE_OPTION] = "None of the other elements fits the goal";
    const context = this.options.pageContext?.();
    return {
      model: this.options.model ?? "jev-latest",
      state: context ? { goal, page: context } : { goal },
      questions: { pick: { type: "choice", instructions: INSTRUCTIONS, criteria } },
    };
  }
}
