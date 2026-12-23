import { z } from "zod";
import type { HistoryEntry } from "./history.js";

/** Keys that move, close or confirm. Nothing that deletes, and no shortcuts. */
export const ScriptKeySchema = z.enum([
  "Enter",
  "Escape",
  "Tab",
  "ArrowDown",
  "ArrowUp",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageDown",
  "PageUp",
]);

/** Literal text, or the NAME of a variable whose value only the agent knows. */
export const ScriptTextSchema = z.union([
  z.strictObject({ text: z.string().max(500) }),
  z.strictObject({ variable: z.string().min(1) }),
]);
export type ScriptText = z.infer<typeof ScriptTextSchema>;

const SelectorSchema = z.string().min(1).max(300);

/** One link of the chain that points at an element, from the outside in. */
export const ScriptPointerSchema = z.discriminatedUnion("by", [
  z.object({
    by: z.literal("role"),
    /** Playwright builds a selector from it by plain concatenation. */
    role: z.string().regex(/^[a-z]+$/),
    name: ScriptTextSchema.optional(),
    exact: z.boolean(),
  }),
  z.object({
    by: z.enum(["label", "placeholder", "text"]),
    value: ScriptTextSchema,
    exact: z.boolean(),
  }),
  z.object({ by: z.literal("css"), selector: SelectorSchema }),
  z.object({ by: z.literal("frame"), selector: SelectorSchema }),
  z.object({ by: z.literal("containing"), value: ScriptTextSchema }),
  /** Counts visible matches; -1 = the last one. */
  z.object({ by: z.literal("nth"), index: z.number().int().min(-1).max(999) }),
]);
export type ScriptPointer = z.infer<typeof ScriptPointerSchema>;

/** Calls that touch the page: each one counts as a step of the run. */
export const ScriptActSchema = z.discriminatedUnion("do", [
  z.object({ do: z.enum(["click", "hover", "check", "uncheck"]) }),
  z.object({ do: z.enum(["fill", "type", "select"]), value: ScriptTextSchema }),
  z.object({ do: z.literal("press"), key: ScriptKeySchema }),
]);
export type ScriptAct = z.infer<typeof ScriptActSchema>;

/** Calls that only look, wait or scroll. */
export const ScriptLookSchema = z.object({
  do: z.enum(["wait", "scroll", "outline", "readText", "readValue"]),
});
export type ScriptLook = z.infer<typeof ScriptLookSchema>;
export type ScriptCall = ScriptAct | ScriptLook;

/** One line of a script. It is data: the agent carries it out, nothing ever evaluates `source`. */
export const ScriptLineSchema = z.object({
  /** The line as the model wrote it, to show it again. */
  source: z.string(),
  at: z.array(ScriptPointerSchema).max(8),
  call: z.union([ScriptActSchema, ScriptLookSchema]),
});
export type ScriptLine = z.infer<typeof ScriptLineSchema>;

/** A script of this stuck point that did not solve it yet: what was written and what came of it. */
export type ScriptAttempt = { script: string; result: string };

export type ScriptRequest = {
  /** The user's goal exactly as written. */
  task: string;
  /** The step that does not work, and why. */
  trouble: string;
  url: string;
  /** Accessibility outline of the page. Untrusted, without field values. */
  outline: string;
  variableNames: readonly string[];
  history: readonly HistoryEntry[];
  /** Oldest first. */
  attempts: readonly ScriptAttempt[];
};

export type ScriptAnswer =
  | { kind: "script"; lines: ScriptLine[] }
  /** Something in it is not part of the language, so none of it runs. */
  | { kind: "refused"; script: string; why: string }
  | { kind: "none"; reason: string };

/** Writes a short script for one step that does not work. */
export interface Scripter {
  write(req: ScriptRequest, signal: AbortSignal): Promise<ScriptAnswer>;
}
