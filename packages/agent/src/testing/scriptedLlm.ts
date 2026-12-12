import { createFakeLanguageModel } from "@desirepath/decision/testing";
import { DECIDE_MARKER, DONE_MARKER } from "@desirepath/decision";

/** One scripted pick: the element by role and name, or the first prompt line matching `match`. */
export type ScriptStep = { role: string; name: string } | { match: RegExp };

/** Finds the candidate id in the prompt line `- c3 | button | "Sign in" | actions: click`. */
function idFor(prompt: string, step: ScriptStep): string | null {
  const line = prompt
    .split("\n")
    .find((l) =>
      "match" in step
        ? step.match.test(l)
        : l.includes(`| ${step.role} | ${JSON.stringify(step.name)} |`),
    );
  return line?.match(/^- (\S+)/)?.[1] ?? null;
}

/**
 * Fake LLM: decision calls walk through `script` (one entry per call, null id when the scripted
 * element is not on the page); "done?" calls answer true once `doneWhenPageHas` is listed.
 */
export function scriptedLlm(script: readonly ScriptStep[], doneWhenPageHas: string) {
  let next = 0;
  return createFakeLanguageModel((prompt) => {
    if (prompt.includes(DONE_MARKER)) {
      return { done: prompt.includes(`"${doneWhenPageHas}"`), reason: "scripted" };
    }
    if (!prompt.includes(DECIDE_MARKER)) return { variable: null, value: "x" };
    const step = script[next++];
    const candidateId = step ? idFor(prompt, step) : null;
    return { candidateId, confidence: 0.9, reason: "scripted" };
  });
}
