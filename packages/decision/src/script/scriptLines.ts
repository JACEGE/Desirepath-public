/** How a line of the language starts; `page.` may be left out before the calls that point at something. */
const SCRIPT_LINE = /^(?:await\s+)?(?:page\s*\.|(?:getBy[A-Z]\w*|locator|frameLocator)\s*\()/;
const STUCK_LINE = /^stuck\s*(?:\||$)/i;
/** Marks of code: such a line may matter to the others, so it is never skipped. */
const CODE_START =
  /^(?:const|let|var|await|async|if|for|while|return|import|function|try|expect|document|window|browser|context)\b/;
const CODE = /=>|[;{}]\s*$|\w\([^)]*\)\s*\.?$|^\s*[)}\]]|\s=\s/;

const isProse = (line: string): boolean => !CODE_START.test(line) && !CODE.test(line);

/**
 * The lines of an answer that must all be in the language: without code fences and comments, and
 * without the sentences a model writes before and after its script. Between two script lines
 * nothing is skipped.
 */
export function scriptLines(answer: string): string[] {
  const written = answer
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("```") && !line.startsWith("//"));
  const isScript = (line: string): boolean => SCRIPT_LINE.test(line) || STUCK_LINE.test(line);
  const first = written.findIndex(isScript);
  if (first < 0) return written;
  const last = written.findLastIndex(isScript);
  const before = written.slice(0, first).filter((line) => !isProse(line));
  const after = written.slice(last + 1).filter((line) => !isProse(line));
  return [...before, ...written.slice(first, last + 1), ...after];
}

/** What follows a "stuck" from its first call on: some models give up first and then write a script after all. */
export function afterStuck(lines: readonly string[]): string[] {
  const first = lines.findIndex((line) => SCRIPT_LINE.test(line));
  return first < 0 ? [] : lines.slice(first);
}

/** Adds the `page.` a model left out. */
export function fromPage(source: string): string {
  const line = source.replace(/^await\s+/, "").replace(/\s*;$/, "");
  return SCRIPT_LINE.test(line) && !/^page\s*\./.test(line) ? `page.${line}` : line;
}
