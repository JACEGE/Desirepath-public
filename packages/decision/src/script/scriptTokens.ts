import { NotInLanguage } from "./NotInLanguage.js";

/** An argument of a call as written; an object holds only simple values. */
export type Simple =
  | { type: "string"; value: string }
  | { type: "variable"; value: string }
  | { type: "number"; value: number }
  | { type: "boolean"; value: boolean };
export type Argument = Simple | { type: "object"; value: ReadonlyMap<string, Simple> };
export type WrittenCall = { method: string; args: Argument[] };

type Token = { type: "word" | "variable" | "string" | "number" | "sign"; text: string };

const TOKEN =
  /\s*(?:\$([A-Za-z]\w*)|([A-Za-z_]\w*)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(-?\d{1,6})\b|([.(){},:]))/y;
const ESCAPES: Readonly<Record<string, string>> = { n: "\n", t: "\t" };

function unquote(quoted: string): string {
  return quoted.slice(1, -1).replace(/\\(.)/g, (_all, c: string) => {
    if (/[\\"']/.test(c)) return c;
    const known = ESCAPES[c];
    if (known === undefined) throw new NotInLanguage(`the escape \\${c} is not allowed`);
    return known;
  });
}

function tokenize(line: string): Token[] {
  const tokens: Token[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < line.length) {
    const at = TOKEN.lastIndex;
    const found = TOKEN.exec(line);
    if (!found) throw new NotInLanguage(`cannot read ${JSON.stringify(line.slice(at, at + 20))}`);
    const [, variable, word, quoted, number, sign] = found;
    if (variable !== undefined) tokens.push({ type: "variable", text: variable });
    else if (word !== undefined) tokens.push({ type: "word", text: word });
    else if (quoted !== undefined) tokens.push({ type: "string", text: unquote(quoted) });
    else if (number !== undefined) tokens.push({ type: "number", text: number });
    else tokens.push({ type: "sign", text: sign ?? "" });
  }
  return tokens;
}

/** Reads `page.a(...).b(...)`: only this shape, no expressions. */
class CallReader {
  private at = 0;

  constructor(private readonly tokens: readonly Token[]) {}

  read(): WrittenCall[] {
    if (this.take("word") !== "page") throw new NotInLanguage("a line must start with page.");
    const calls: WrittenCall[] = [];
    while (this.at < this.tokens.length) {
      this.sign(".");
      const method = this.take("word");
      if (!this.next("(")) throw new NotInLanguage(`".${method}" is not a call of the language`);
      calls.push({ method, args: this.list(")", () => this.argument()) });
    }
    return calls;
  }

  private argument(): Argument {
    if (!this.next("{")) return this.simple();
    this.sign("{");
    const entries = this.entries();
    return { type: "object", value: new Map(entries) };
  }

  private entries(): [string, Simple][] {
    const out: [string, Simple][] = [];
    while (!this.next("}")) {
      const key = this.take("word");
      this.sign(":");
      out.push([key, this.simple()]);
      if (!this.next("}")) this.sign(",");
    }
    this.sign("}");
    return out;
  }

  private simple(): Simple {
    const token = this.tokens[this.at++];
    const text = token?.text ?? "nothing";
    if (token?.type === "string" || token?.type === "variable") {
      return { type: token.type, value: text };
    }
    if (token?.type === "number") return { type: "number", value: Number(text) };
    if (text === "true" || text === "false") return { type: "boolean", value: text === "true" };
    throw new NotInLanguage(
      `an argument must be "text", a $variable, a number or { name: ... }, not ${text}`,
    );
  }

  private list(end: string, item: () => Argument): Argument[] {
    this.sign("(");
    const out: Argument[] = [];
    while (!this.next(end)) {
      out.push(item());
      if (!this.next(end)) this.sign(",");
    }
    this.sign(end);
    return out;
  }

  private next(sign: string): boolean {
    const token = this.tokens[this.at];
    return token?.type === "sign" && token.text === sign;
  }

  private sign(sign: string): void {
    if (!this.next(sign)) {
      throw new NotInLanguage(
        `expected "${sign}" but found "${this.tokens[this.at]?.text ?? "the end of the line"}"`,
      );
    }
    this.at += 1;
  }

  private take(type: Token["type"]): string {
    const token = this.tokens[this.at++];
    if (token?.type !== type) throw new NotInLanguage(`unexpected "${token?.text ?? "end"}"`);
    return token.text;
  }
}

export function readCalls(line: string): WrittenCall[] {
  return new CallReader(tokenize(line)).read();
}
