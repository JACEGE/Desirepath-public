import { generateText, Output, type LanguageModel, type UserContent } from "ai";
import type { z } from "zod";

/** One structured-output call; the result is re-validated with the same Zod schema. */
export async function askStructured<S extends z.ZodType>(args: {
  model: LanguageModel;
  schema: S;
  system: string;
  content: UserContent;
  signal: AbortSignal;
}): Promise<z.infer<S>> {
  const result = await generateText({
    model: args.model,
    output: Output.object({ schema: args.schema }),
    system: args.system,
    messages: [{ role: "user", content: args.content }],
    abortSignal: args.signal,
  });
  return args.schema.parse(result.output);
}
