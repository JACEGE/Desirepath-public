import { MockLanguageModelV4 } from "ai/test";

type PromptLike = ReadonlyArray<{
  content: string | ReadonlyArray<{ type: string; text?: string }>;
}>;

export type FakeResponder = (promptText: string, callIndex: number) => unknown;

/** Flattens system + text parts of a call's prompt into one string. */
export function promptText(prompt: PromptLike): string {
  return prompt
    .map((m) =>
      typeof m.content === "string"
        ? m.content
        : m.content.map((p) => (p.type === "text" ? (p.text ?? "") : "")).join("\n"),
    )
    .join("\n");
}

/**
 * Deterministic AI SDK language model for tests: `respond` returns the text of the
 * answer or, for a structured-output call, the JSON object. Exposes `calls` for assertions.
 */
export function createFakeLanguageModel(respond: FakeResponder): MockLanguageModelV4 {
  let index = 0;
  return new MockLanguageModelV4({
    doGenerate: async (options) => {
      const answer = respond(promptText(options.prompt), index++);
      return {
        content: [
          { type: "text", text: typeof answer === "string" ? answer : JSON.stringify(answer) },
        ],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
}
