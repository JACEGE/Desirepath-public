import { createFakeLanguageModel } from "@desirepath/decision/testing";
import {
  DECIDE_MARKER,
  DONE_MARKER,
  LlmDecisionModel,
  LlmGoalJudge,
  LlmTextFiller,
} from "@desirepath/decision";
import type { AgentDeps } from "../AgentDeps.js";

/** Finds the candidate id of the first preferred name that the prompt lists. */
function pick(prompt: string, preferred: readonly string[]): string | null {
  for (const name of preferred) {
    const line = prompt.split("\n").find((l) => l.includes(`| ${JSON.stringify(name)} |`));
    const id = line?.match(/^- (\S+)/)?.[1];
    if (id) return id;
  }
  return null;
}

/**
 * Stateless fake LLM: always clicks the first element of `preferred` that is on the page (null when
 * none is), so it behaves the same on a retry unless the page offers something else. Keeps every
 * decision prompt for assertions.
 */
export function preferenceLlm(preferred: readonly string[]) {
  const prompts: string[] = [];
  const model = createFakeLanguageModel((prompt) => {
    if (prompt.includes(DONE_MARKER)) return { done: false, reason: "see isDone" };
    if (!prompt.includes(DECIDE_MARKER)) return { variable: null, value: "x" };
    prompts.push(prompt);
    return { candidateId: pick(prompt, preferred), confidence: 0.9, reason: "preferred" };
  });
  return { model, prompts };
}

/** Deps around a preferenceLlm; `isDone` must be passed to the Agent separately. */
export function preferenceDeps(preferred: readonly string[]) {
  const llm = preferenceLlm(preferred);
  const deps: Pick<AgentDeps, "rungs" | "textFiller" | "goalJudge"> = {
    rungs: [{ name: "llm", model: new LlmDecisionModel({ model: llm.model }) }],
    textFiller: new LlmTextFiller({ model: llm.model }),
    goalJudge: new LlmGoalJudge({ model: llm.model }),
  };
  return { deps, prompts: llm.prompts };
}
