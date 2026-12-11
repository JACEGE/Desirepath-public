import type { AgentDeps } from "../AgentDeps.js";

/** Counts how often any model-backed collaborator is touched; every call throws. */
export function throwingDeps(): Pick<AgentDeps, "rungs" | "textFiller" | "goalJudge"> & {
  calls: () => number;
} {
  let calls = 0;
  const boom = async (): Promise<never> => {
    calls += 1;
    throw new Error("LLM must not be called during replay");
  };
  return {
    calls: () => calls,
    rungs: [{ name: "llm", model: { decide: boom } }],
    textFiller: { resolve: boom },
    goalJudge: { judge: boom },
  };
}
