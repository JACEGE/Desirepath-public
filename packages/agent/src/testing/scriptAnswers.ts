import type { Page } from "playwright";
import { LlmScripter } from "@desirepath/decision";
import { createFakeLanguageModel, promptText } from "@desirepath/decision/testing";
import { Agent } from "../Agent.js";
import type { AgentDeps } from "../AgentDeps.js";
import type { AgentConfigInput } from "../config.js";
import { type Turn, nameGrounder, scriptedPlanner } from "./scriptedPlan.js";
import { throwingDeps } from "./throwingDeps.js";

/** The real scripter on a fake model that gives one answer per call; the last one repeats. */
export function answeringScripter(answers: readonly string[]) {
  const model = createFakeLanguageModel((_prompt, i) => answers[Math.min(i, answers.length - 1)]);
  const prompts = () => model.doGenerateCalls.map((call) => promptText(call.prompt));
  return { scripter: new LlmScripter({ model }), prompts };
}

/** One run in which the planner is scripted by name and the scripter by its raw answers. */
export async function runScripted(args: {
  page: Page;
  plans: readonly Turn[];
  answers: readonly string[];
  config?: AgentConfigInput;
  deps?: Partial<AgentDeps>;
  task?: string;
}) {
  const { scripter, prompts } = answeringScripter(args.answers);
  const logs: string[] = [];
  const cascade = throwingDeps();
  const planner = scriptedPlanner(args.plans);
  const deps = {
    ...cascade,
    planner,
    grounder: nameGrounder(),
    scripter,
    logger: { warn: (...all: unknown[]) => void logs.push(JSON.stringify(all)) },
    ...args.deps,
  };
  const agent = new Agent(args.page, { dbPath: ":memory:", ...args.config }, deps);
  const result = await agent.run(args.task ?? "plan the trip");
  return { result, planner, prompts: prompts(), logs, cascadeCalls: cascade.calls };
}
