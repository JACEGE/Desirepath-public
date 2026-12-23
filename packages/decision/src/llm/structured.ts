import { generateText, Output, type LanguageModel, type UserContent } from "ai";
import type { z } from "zod";

type ProviderOptions = Parameters<typeof generateText>[0]["providerOptions"];

/**
 * For short text decisions: Claude models may think by default, which only adds latency here.
 * Other providers ignore the `anthropic` key.
 */
export const NO_THINKING = {
  anthropic: { thinking: { type: "disabled" } },
} satisfies ProviderOptions;

/** One structured-output call; the result is re-validated with the same Zod schema. */
export async function askStructured<S extends z.ZodType>(args: {
  model: LanguageModel;
  schema: S;
  system: string;
  content: UserContent;
  signal: AbortSignal;
  providerOptions?: ProviderOptions;
}): Promise<z.infer<S>> {
  const result = await generateText({
    model: args.model,
    output: Output.object({ schema: args.schema }),
    system: args.system,
    messages: [{ role: "user", content: args.content }],
    abortSignal: args.signal,
    ...(args.providerOptions ? { providerOptions: args.providerOptions } : {}),
  });
  return args.schema.parse(result.output);
}
