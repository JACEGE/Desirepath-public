import { pageNow, withPageState } from "./pageStateFacade.js";
import type { FacadeTools } from "./stagehandFacade.js";
import type { RunContext } from "./types.js";

export type FacadeLoop = { facade: FacadeTools; prompt: string; cached: boolean };
export type FacadeLoopName = "published" | "tuned";
type LoopContext = Pick<RunContext, "task" | "page">;

const PAGE_IS_OPEN = [
  "This page is already open, do not load it again.",
  "The answer of every run ends with a new snapshot of the page.",
  "Its IDs are valid, so call snapshot only when the page may have changed since.",
].join(" ");

export function goalPrompt(
  goal: string,
  url: string,
  variables: Readonly<Record<string, string>>,
): string {
  const values = Object.entries(variables).map(([name, value]) => `- ${name}: ${value}`);
  return [
    goal,
    `You are starting your task on this url: ${url}`,
    ...(values.length > 0 ? [`Values for form fields:\n${values.join("\n")}`] : []),
  ].join("\n\n");
}

const promptOf = ({ task, page }: LoopContext): string =>
  goalPrompt(task.goal, page.url(), task.variables);

export const FACADE_LOOPS: Readonly<
  Record<FacadeLoopName, (ctx: LoopContext, facade: FacadeTools) => Promise<FacadeLoop>>
> = {
  published: async (ctx, facade) => ({ facade, prompt: promptOf(ctx), cached: false }),
  tuned: async (ctx, facade) => ({
    facade: withPageState(facade),
    prompt: [promptOf(ctx), PAGE_IS_OPEN, pageNow(await facade.snapshot({}))].join("\n\n"),
    cached: true,
  }),
};
