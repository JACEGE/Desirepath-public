// Lists the largest source files and fails when any exceeds the hard line limit
// (same limit as the max-lines lint rule; this is a second line of defence).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const MAX_LINES = 300;
const TOP = 10;
const root = new URL("..", import.meta.url).pathname;
const SOURCE = /\.(ts|tsx|mts|js|mjs)$/;
const SKIP_DIRS = new Set(["node_modules", "dist"]);

function walk(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) return SKIP_DIRS.has(entry) ? [] : walk(p);
    return SOURCE.test(entry) ? [p] : [];
  });
}

const roots = [join(root, "scripts")];
for (const pkg of readdirSync(join(root, "packages"))) {
  for (const sub of ["src", "scripts"]) {
    const dir = join(root, "packages", pkg, sub);
    if (statSync(dir, { throwIfNoEntry: false })?.isDirectory()) roots.push(dir);
  }
}

/** Same count as `wc -l`/oxlint max-lines without skipping blanks or comments. */
const countLines = (file) => readFileSync(file, "utf8").split("\n").length - 1 || 0;

const files = roots
  .flatMap(walk)
  .map((file) => ({ file: relative(root, file), lines: countLines(file) }))
  .sort((a, b) => b.lines - a.lines);

for (const { file, lines } of files.slice(0, TOP))
  console.log(`${String(lines).padStart(5)}  ${file}`);

const tooBig = files.filter((f) => f.lines > MAX_LINES);
if (tooBig.length > 0) {
  console.error(`\nloc: ${tooBig.length} file(s) exceed ${MAX_LINES} lines:`);
  for (const { file, lines } of tooBig) console.error(`  ${lines}  ${file}`);
  process.exit(1);
}
console.log(`loc: ok (max ${MAX_LINES})`);
