import type { LanguageModel } from "ai";
import type { Candidate, Goal, TextFiller } from "@desirepath/core";
import type { PlaceholderTextFiller, TextFill } from "../TextFill.js";
import { fillSystem, fillUserText } from "./prompts.js";
import { LlmFillSchema } from "./schemas.js";
import { askStructured, NO_THINKING } from "./structured.js";
import { matchVariable, placeholderFor } from "./variableMatch.js";

type ResolveArgs = { field: Candidate; goal: Goal; variables: Readonly<Record<string, string>> };

/**
 * Fills fields from configured variables. Name heuristics first (no LLM call); only when no
 * variable matches is the LLM asked, and it only ever sees variable NAMES, never values.
 * Also implements core's TextFiller (value only, no abort support).
 */
export class LlmTextFiller implements PlaceholderTextFiller, TextFiller {
  constructor(private readonly options: { model?: LanguageModel } = {}) {}

  async valueFor(field: Candidate, goal: Goal, variables: Record<string, string>): Promise<string> {
    return (await this.resolve({ field, goal, variables }, new AbortController().signal)).value;
  }

  async resolve(args: ResolveArgs, signal: AbortSignal): Promise<TextFill> {
    const names = Object.keys(args.variables);
    const byName = matchVariable(args.field.name, names);
    if (byName !== undefined) return this.fromVariable(args, byName, false);
    if (!this.options.model) throw new Error(`No variable matches field "${args.field.name}"`);
    const answer = await askStructured({
      model: this.options.model,
      schema: LlmFillSchema,
      system: fillSystem(names),
      content: fillUserText({ field: args.field, goal: args.goal, variableNames: names }),
      signal,
      providerOptions: NO_THINKING,
    });
    if (answer.variable !== null && names.includes(answer.variable)) {
      return this.fromVariable(args, answer.variable, true);
    }
    if (answer.value === null) throw new Error(`LLM gave no value for "${args.field.name}"`);
    return { value: answer.value, usedLlm: true };
  }

  private fromVariable(args: ResolveArgs, key: string, usedLlm: boolean): TextFill {
    const value = args.variables[key];
    if (value === undefined) throw new Error(`Variable "${key}" has no value`);
    const placeholder = placeholderFor(key);
    return placeholder === undefined ? { value, usedLlm } : { value, placeholder, usedLlm };
  }
}
