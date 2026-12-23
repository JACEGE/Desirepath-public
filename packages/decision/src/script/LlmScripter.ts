import { generateText, type LanguageModel } from "ai";
import type { ScriptAnswer, ScriptRequest, Scripter } from "@desirepath/core";
import { NO_THINKING } from "../llm/structured.js";
import { parseScript } from "./parseScript.js";
import { SCRIPT_SYSTEM, scriptUserText } from "./scriptPrompt.js";

/** Asks a model for the script; it may think only once a first script did not do it. */
export class LlmScripter implements Scripter {
  constructor(private readonly options: { model: LanguageModel }) {}

  async write(req: ScriptRequest, signal: AbortSignal): Promise<ScriptAnswer> {
    const answer = await generateText({
      model: this.options.model,
      system: SCRIPT_SYSTEM,
      messages: [{ role: "user", content: scriptUserText(req) }],
      abortSignal: signal,
      ...(req.attempts.length > 0 ? {} : { providerOptions: NO_THINKING }),
    });
    return parseScript(answer.text, req.variableNames);
  }
}
