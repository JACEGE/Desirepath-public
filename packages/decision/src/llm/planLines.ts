import { z } from "zod";

/** The kinds that act on an element of the page. */
const ELEMENT_KINDS = ["click", "fill", "select", "press"] as const;

/**
 * One line of the planner's answer. The answer is plain lines, not JSON: output tokens are the
 * latency of a call, and a line needs a third of the tokens of the same step as an object.
 */
const AnswerLineSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.enum(ELEMENT_KINDS),
    /** Number of a listed element. */
    index: z.number().int().nonnegative().optional(),
    name: z.string(),
    value: z.string().optional(),
  }),
  z.object({ kind: z.literal("open"), name: z.string() }),
  z.object({ kind: z.literal("back"), name: z.string() }),
  z.object({ kind: z.literal("done"), name: z.string(), value: z.string().optional() }),
  z.object({ kind: z.literal("stuck"), name: z.string() }),
]);
export type AnswerLine = z.infer<typeof AnswerLineSchema>;
export type ElementLine = Extract<AnswerLine, { index?: number }>;

const LINE = /^([a-z]+)\s*(?:\|\s*(.*))?$/i;
/** Meant as a step, whatever its kind. */
const STEP = /^[a-z]+\s*\|/i;
const NUMBERED = /^(#?)(\d+)\b\s*(.*)$/;
/** Around a name the model copied with the quotes of the list. */
const QUOTED = /^"(.*)"$/;

/** The role the list shows behind a name. */
const ROLE_SUFFIX =
  / \((button|link|tab|menuitem|checkbox|radio|switch|option|textbox|searchbox|combobox|generic)\)$/;

function cleanName(text: string): string {
  const name = text.replace(ROLE_SUFFIX, "");
  return QUOTED.exec(name)?.[1] ?? name;
}

/** Without the # the digits may belong to the name ("2 items"), so it is kept whole. */
function parseElement(text: string): { name: string; index?: number } {
  const [, hash, index, named = ""] = NUMBERED.exec(text) ?? [];
  if (index === undefined) return { name: cleanName(text) };
  return { name: cleanName(hash ? named : text), index: Number(index) };
}

function parseLine(line: string): AnswerLine | undefined {
  const [, word = "", rest = ""] = LINE.exec(line) ?? [];
  const kind = word.toLowerCase();
  const typed = kind === "fill" || kind === "select" || kind === "done";
  // Only the first separator splits: a value may hold one, too.
  const cut = typed ? rest.indexOf("|") : -1;
  const first = (cut < 0 ? rest : rest.slice(0, cut)).trim();
  const parsed = AnswerLineSchema.safeParse({
    kind,
    ...(kind === "done" ? { name: first } : parseElement(first)),
    ...(cut < 0
      ? {}
      : {
          value: rest
            .slice(cut + 1)
            .trim()
            .replace(QUOTED, "$1"),
        }),
  });
  return parsed.success ? parsed.data : undefined;
}

const endsPlan = (line: AnswerLine | undefined, run: readonly AnswerLine[]): boolean =>
  line?.kind === "done" && run[0] !== undefined && run[0].kind !== "done";

/**
 * The steps of an answer. A model that comments although told not to does it before or after them, or
 * corrects itself: the last run of steps counts. A step that cannot be read cuts its run, because
 * what follows may depend on it. A `done` after steps only says where the plan ends.
 */
export function parsePlanLines(answer: string): AnswerLine[] {
  let run: AnswerLine[] = [];
  let state: "comment" | "steps" | "cut" = "comment";
  for (const line of answer.split("\n").map((raw) => raw.trim())) {
    const parsed = parseLine(line);
    if (line === "" || endsPlan(parsed, run)) continue;
    if (!parsed && !STEP.test(line)) {
      state = "comment";
      continue;
    }
    if (state === "comment") {
      run = [];
      state = "steps";
    }
    if (!parsed) state = "cut";
    else if (state === "steps") run.push(parsed);
  }
  return run;
}
