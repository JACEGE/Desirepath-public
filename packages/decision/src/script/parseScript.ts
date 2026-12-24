import {
  type ScriptAnswer,
  type ScriptCall,
  ScriptKeySchema,
  type ScriptLine,
  ScriptLineSchema,
  type ScriptPointer,
  type ScriptText,
} from "@desirepath/core";
import { NotInLanguage } from "./NotInLanguage.js";
import { afterStuck, fromPage, scriptLines } from "./scriptLines.js";
import { type Argument, readCalls, type WrittenCall } from "./scriptTokens.js";

export const MAX_SCRIPT_LINES = 8;
/** Of a refused script, shown to the model again. */
const MAX_ECHO = 1_000;

/** Playwright's own names, because models know them. */
const POINTING = {
  getByRole: "role",
  getByLabel: "label",
  getByPlaceholder: "placeholder",
  getByText: "text",
  locator: "css",
  frameLocator: "frame",
  filter: "containing",
  nth: "nth",
  first: "nth",
  last: "nth",
} as const;
const DOING = {
  click: "click",
  hover: "hover",
  check: "check",
  uncheck: "uncheck",
  scrollIntoViewIfNeeded: "scroll",
  waitFor: "wait",
  fill: "fill",
  pressSequentially: "type",
  selectOption: "select",
  press: "press",
  ariaSnapshot: "outline",
  innerText: "readText",
  inputValue: "readValue",
} as const;

const has = <T extends object>(table: T, key: string): key is Extract<keyof T, string> =>
  Object.hasOwn(table, key);

function textOf(arg: Argument | undefined, what: string): ScriptText {
  if (arg?.type === "string") return { text: arg.value };
  if (arg?.type === "variable") return { variable: arg.value };
  throw new NotInLanguage(`${what} needs "text" or a $variable`);
}

/** What to look for: an empty text would match everything. */
function wantedOf(arg: Argument | undefined, what: string): ScriptText {
  const wanted = textOf(arg, what);
  if ("text" in wanted && wanted.text.trim() === "") throw new NotInLanguage(`${what} is empty`);
  return wanted;
}

/** Plain CSS only: ">>" would open Playwright's other selector engines. */
function selectorOf(arg: Argument | undefined, method: string): string {
  if (arg?.type !== "string") throw new NotInLanguage(`${method} needs a CSS selector as "text"`);
  if (arg.value.includes(">>") || /^\s*(\/\/|\w+=)/.test(arg.value)) {
    throw new NotInLanguage(`${method} takes a plain CSS selector only`);
  }
  return arg.value;
}

function optionsOf(arg: Argument | undefined, method: string, allowed: readonly string[]) {
  if (arg === undefined) return new Map<string, Argument>();
  const known = arg.type === "object" && [...arg.value.keys()].every((k) => allowed.includes(k));
  if (!known) throw new NotInLanguage(`${method} only takes the options ${allowed.join(", ")}`);
  return arg.value;
}

function count(call: WrittenCall, max: number): void {
  if (call.args.length > max) throw new NotInLanguage(`.${call.method}() has too many arguments`);
}

function byRole({ method, args }: WrittenCall): ScriptPointer {
  const [role, second] = args;
  if (role?.type !== "string") throw new NotInLanguage("getByRole needs a role");
  const options = optionsOf(second, method, ["name", "exact"]);
  const name = options.get("name");
  return {
    by: "role",
    role: role.value,
    ...(name ? { name: wantedOf(name, "name") } : {}),
    exact: options.get("exact")?.value === true,
  };
}

function byIndex({ method, args }: WrittenCall): ScriptPointer {
  if (method !== "nth") return { by: "nth", index: method === "first" ? 0 : -1 };
  const [index] = args;
  if (index?.type !== "number") throw new NotInLanguage("nth needs a number");
  return { by: "nth", index: index.value };
}

const MOST_ARGUMENTS: Readonly<Record<string, number>> = {
  getByRole: 2,
  getByLabel: 2,
  getByPlaceholder: 2,
  getByText: 2,
  first: 0,
  last: 0,
};

function pointer(call: WrittenCall): ScriptPointer {
  const { method, args } = call;
  if (!has(POINTING, method)) throw new NotInLanguage(`.${method}() is not in the language here`);
  count(call, MOST_ARGUMENTS[method] ?? 1);
  const by = POINTING[method];
  const [first, second] = args;
  switch (by) {
    case "role":
      return byRole(call);
    case "nth":
      return byIndex(call);
    case "css":
    case "frame":
      return { by, selector: selectorOf(first, method) };
    case "containing":
      return { by, value: wantedOf(optionsOf(first, method, ["hasText"]).get("hasText"), method) };
    default: {
      const exact = optionsOf(second, method, ["exact"]).get("exact")?.value === true;
      return { by, value: wantedOf(first, method), exact };
    }
  }
}

function action(call: WrittenCall): ScriptCall {
  const { method, args } = call;
  if (!has(DOING, method)) {
    const why = has(POINTING, method) ? "does nothing with the element" : "is not in the language";
    throw new NotInLanguage(`.${method}() ${why}. A line ends with ${endings()}`);
  }
  const what = DOING[method];
  if (what === "press") {
    count(call, 1);
    const key = ScriptKeySchema.safeParse(args[0]?.value);
    if (!key.success) {
      throw new NotInLanguage(`press only knows ${ScriptKeySchema.options.join(", ")}`);
    }
    return { do: what, key: key.data };
  }
  if (what === "fill" || what === "type" || what === "select") {
    count(call, 1);
    return { do: what, value: textOf(args[0], method) };
  }
  count(call, 0);
  return { do: what };
}

const endings = (): string => Object.keys(DOING).join(", ");

function checkPlace(at: readonly ScriptPointer[], call: ScriptCall): void {
  const last = at.at(-1)?.by;
  const whole = call.do === "outline" || call.do === "readText";
  if ((last === undefined || last === "frame") && !whole) {
    throw new NotInLanguage("point at an element first");
  }
  at.forEach((part, i) => {
    const before = at[i - 1]?.by;
    const needsElement = part.by === "nth" || part.by === "containing";
    if (needsElement && (before === undefined || before === "frame")) {
      throw new NotInLanguage("filter, nth, first and last come after an element");
    }
  });
}

function variablesIn(line: Pick<ScriptLine, "at" | "call">): string[] {
  const texts = line.at.map((p) => ("value" in p ? p.value : "name" in p ? p.name : undefined));
  if ("value" in line.call) texts.push(line.call.value);
  return texts.flatMap((t) => (t && "variable" in t ? [t.variable] : []));
}

function parseLine(source: string, variableNames: readonly string[]): ScriptLine {
  const calls = readCalls(fromPage(source));
  const last = calls.at(-1);
  if (!last) throw new NotInLanguage("the line does nothing");
  const call = action(last);
  const at = calls.slice(0, -1).map(pointer);
  checkPlace(at, call);
  const unknown = variablesIn({ at, call }).find((name) => !variableNames.includes(name));
  if (unknown !== undefined)
    throw new NotInLanguage(`there is no variable $${unknown}, write the text itself`);
  const line = ScriptLineSchema.safeParse({ source, at, call });
  if (line.success) return line.data;
  throw new NotInLanguage(line.error.issues[0]?.message ?? "not valid");
}

/**
 * Turns a model's answer into typed steps. Strict on purpose: the text is never evaluated, and one
 * line outside the language refuses the whole script, because the others may depend on it.
 */
export function parseScript(answer: string, variableNames: readonly string[]): ScriptAnswer {
  const written = scriptLines(answer);
  const stuck = /^stuck\s*(?:\|\s*(.*))?$/i.exec(written[0] ?? "");
  if (!stuck) return readScript(written, variableNames);
  const script = readScript(afterStuck(written), variableNames);
  return script.kind === "script" ? script : { kind: "none", reason: stuck[1] ?? "" };
}

function readScript(written: readonly string[], variableNames: readonly string[]): ScriptAnswer {
  const script = written.join("\n").slice(0, MAX_ECHO);
  const refuse = (why: string): ScriptAnswer => ({ kind: "refused", script, why });
  if (written.length === 0) return refuse("the script is empty");
  if (written.length > MAX_SCRIPT_LINES) return refuse(`at most ${MAX_SCRIPT_LINES} lines`);
  const lines: ScriptLine[] = [];
  for (const [i, source] of written.entries()) {
    try {
      lines.push(parseLine(source, variableNames));
    } catch (error) {
      if (error instanceof NotInLanguage) return refuse(`line ${i + 1}: ${error.message}`);
      throw error;
    }
  }
  return { kind: "script", lines };
}
