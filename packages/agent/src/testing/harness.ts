import { chromium, type Browser, type Page } from "playwright";
import { LlmDecisionModel, LlmGoalJudge, LlmTextFiller } from "@desirepath/decision";
import type { AgentDeps } from "../AgentDeps.js";
import { scriptedLlm, type ScriptStep } from "./scriptedLlm.js";
import { startFixtureServer, type FixtureServer } from "./testServer.js";

export type Harness = {
  server: FixtureServer;
  browser: Browser;
  newPage(): Promise<Page>;
  close(): Promise<void>;
};

export async function startHarness(): Promise<Harness> {
  const server = await startFixtureServer();
  const browser = await chromium.launch();
  return {
    server,
    browser,
    newPage: async () => (await browser.newContext()).newPage(),
    close: async () => {
      await browser.close();
      await server.close();
    },
  };
}

/** Deps wired to one scripted fake LLM for decisions, the done-check and text filling. */
export function scriptedDeps(
  script: readonly ScriptStep[],
  doneWhenPageHas: string,
): Pick<AgentDeps, "rungs" | "textFiller" | "goalJudge"> & { llm: ReturnType<typeof scriptedLlm> } {
  const llm = scriptedLlm(script, doneWhenPageHas);
  return {
    llm,
    rungs: [{ name: "llm", model: new LlmDecisionModel({ model: llm }) }],
    textFiller: new LlmTextFiller({ model: llm }),
    goalJudge: new LlmGoalJudge({ model: llm }),
  };
}
