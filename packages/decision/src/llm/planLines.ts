import { z } from "zod";

/** The kinds that act on an element of the page. */
const ELEMENT_KINDS = ["click", "fill", "select", "press"] as const;

const ElementLineSchema = z.object({
  kind: z.enum(ELEMENT_KINDS),
  /** Number of a listed element. */
  index: z.number().int().nonnegative().optional(),
  name: z.string(),
  /** As the list shows them, when a line of it was copied without its number. */
  role: z.string().optional(),
  context: z.string().optional(),
  value: z.string().optional(),
});

/**
 * One line of the planner's answer. The answer is plain lines, not JSON: output tokens are the
 * latency of a call, and a line needs a third of the tokens of the same step as an object.
 */
const AnswerLineSchema = z.discriminatedUnion("kind", [
  ElementLineSchema,
  z.object({ kind: z.literal("open"), name: z.string() }),
  z.object({ kind: z.literal("back"), name: z.string() }),
  z.object({ kind: z.literal("wait"), name: z.string() }),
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

const ROLES =
  "button|link|tab|menuitem|checkbox|radio|switch|option|textbox|searchbox|combobox|listbox|spinbutton|slider|generic";
/** A line of the list without its number: name, role, card text, state. The name may be missing. */
const LISTED = new RegExp(
  String.raw`^(.*?)(?:^| )\((${ROLES})\)(?: in "((?:[^"\\]|\\.)*)"?)?(?: \|.*)?$`,
);

type Named = Pick<z.infer<typeof ElementLineSchema>, "name" | "role" | "context">;

function readName(text: string): Named {
  const [, listed, role, context] = LISTED.exec(text) ?? [];
  const name = listed ?? text;
  return {
    name: QUOTED.exec(name)?.[1] ?? name,
    ...(role === undefined ? {} : { role }),
    ...(context === undefined ? {} : { context: context.replace(/\\(.)/g, "$1") }),
  };
}

/** Without the # the digits may belong to the name ("2 items"), so it is kept whole. */
function parseElement(text: string): Named & { index?: number } {
  const [, hash, index, named = ""] = NUMBERED.exec(text) ?? [];
  if (index === undefined) return readName(text);
  return { ...readName(hash ? named : text), index: Number(index) };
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

/** A `done` after steps, not a verdict. */
const endsPlan = (line: AnswerLine | undefined, first: AnswerLine | undefined): boolean =>
  line?.kind === "done" && first !== undefined && first.kind !== "done";

/** `closed` = the last line says that nothing is left to do after the steps before it. */
export type PlanAnswer = { lines: AnswerLine[]; closed: boolean };

/** Steps without a comment in between; `cut` = one that cannot be read ended them. */
type Block = { comments: string[]; steps: AnswerLine[]; cut: boolean };

const emptyBlock = (): Block => ({ comments: [], steps: [], cut: false });
const isEmpty = ({ steps, cut }: Block): boolean => steps.length === 0 && !cut;

/** A comment that takes back the steps before it: "Wait - ...", "Correction: ...". */
const TAKEN_BACK =
  /^\W*(?:wait|no|sorry|oops|actually|hold on|moment|halt|nein)\s*[^\p{L}\p{N}\s]|\b(?:correction|corrected|revised|korrektur|korrigiert)/iu;

/** The same step, whether its element is numbered or not. */
function sameStep(a: AnswerLine, b: AnswerLine): boolean {
  const key = (line: AnswerLine) =>
    [
      line.kind,
      line.name.toLowerCase() || ("index" in line ? line.index : ""),
      "context" in line ? line.context : "",
      "value" in line ? line.value : "",
    ].join("|");
  return key(a) === key(b);
}

/** Whether all the steps come again, in this order. */
function repeats(steps: readonly AnswerLine[], later: readonly AnswerLine[]): boolean {
  let found = 0;
  for (const step of later) {
    const wanted = steps[found];
    if (wanted && sameStep(wanted, step)) found += 1;
  }
  return found === steps.length;
}

/** Whether `next` replaces the steps before it: they are a verdict, taken back, or written again. */
function startsAnew(before: Block, next: Block): boolean {
  const [first] = before.steps;
  const [start] = next.steps;
  if (!first || first.kind === "done" || first.kind === "stuck") return true;
  if (next.comments.some((comment) => TAKEN_BACK.test(comment))) return true;
  return (start !== undefined && sameStep(first, start)) || repeats(before.steps, next.steps);
}

function join(before: Block, next: Block): Block {
  if (isEmpty(next)) return before;
  if (startsAnew(before, next)) return next;
  return before.cut ? before : { ...next, steps: [...before.steps, ...next.steps] };
}

/**
 * The steps of an answer. A model that comments although told not to does it around its steps: they go on
 * after a comment, unless it corrects itself and starts again. A step that cannot be read cuts the plan,
 * because what follows may depend on it. A `done` after steps only says where the plan ends.
 */
export function parsePlanLines(answer: string): PlanAnswer {
  const blocks = [emptyBlock()];
  let block = blocks[0] ?? emptyBlock();
  let first: AnswerLine | undefined;
  let last: AnswerLine | undefined;
  for (const line of answer.split("\n").map((raw) => raw.trim())) {
    if (line === "") continue;
    const parsed = parseLine(line);
    last = parsed;
    if (endsPlan(parsed, first)) continue;
    if (!parsed && !STEP.test(line)) {
      if (!isEmpty(block)) blocks.push((block = emptyBlock()));
      block.comments.push(line);
      continue;
    }
    if (!parsed) block.cut = true;
    else if (!block.cut) block.steps.push(parsed);
    first = block.steps[0];
  }
  const { steps, cut } = blocks.reduce(join);
  return { lines: steps, closed: !cut && endsPlan(last, steps[0]) };
}
