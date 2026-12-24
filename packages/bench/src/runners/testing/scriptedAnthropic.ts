import { z } from "zod";

const RequestSchema = z.looseObject({
  system: z.array(z.object({ text: z.string() })).optional(),
  tools: z.array(z.looseObject({ name: z.string() })).optional(),
  tool_choice: z.looseObject({ type: z.string() }).optional(),
  messages: z.array(z.object({ role: z.string(), content: z.unknown() })).default([]),
});
export type AnthropicRequest = z.infer<typeof RequestSchema>;

export type Turn = (request: AnthropicRequest) => Record<string, unknown>;

const message = (content: unknown[], stopReason: string): Record<string, unknown> => ({
  id: "m",
  type: "message",
  role: "assistant",
  model: "claude-haiku-5-5",
  content,
  stop_reason: stopReason,
  usage: { input_tokens: 1, output_tokens: 1 },
});

export const billed = (
  reply: Record<string, unknown>,
  usage: Record<string, number>,
): Record<string, unknown> => ({ ...reply, usage });

export const says = (text: string): Record<string, unknown> =>
  message([{ type: "text", text }], "end_turn");

export const calls = (...tools: { name: string; input: unknown }[]): Record<string, unknown> =>
  message(
    tools.map((tool, i) => ({ type: "tool_use", id: `t${i}`, ...tool })),
    "tool_use",
  );

export const textOf = (request: AnthropicRequest | undefined): string =>
  JSON.stringify(request?.messages ?? []);

export function scriptedAnthropic(turns: readonly Turn[]): {
  fetch: typeof fetch;
  requests: AnthropicRequest[];
} {
  const requests: AnthropicRequest[] = [];
  const network = globalThis.fetch;
  return {
    requests,
    fetch: async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (new URL(url).host !== "api.anthropic.com") return network(input, init);
      const request = RequestSchema.parse(JSON.parse(String(init?.body)));
      requests.push(request);
      const turn = turns[Math.min(requests.length, turns.length) - 1];
      return Response.json(turn?.(request) ?? says("done"));
    },
  };
}
