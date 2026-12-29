// Enforces the package dependency rules from docs/architecture.md.
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { builtinModules } from "node:module";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const pkgsDir = join(root, "packages");
const SCOPE = "@desirepath/";

/** Allowed external (non-node, non-workspace) packages per package; undefined = unrestricted. */
const externalRules = {
  core: ["zod"],
  memory: ["zod", "better-sqlite3"],
  decision: ["zod", "ai"], // "ai": Vercel AI SDK, the only LLM abstraction (providers are injected by callers)
  // "@ai-sdk/anthropic": the one concrete LLM provider, wired in agent/src/providers (createDefaultDeps)
  agent: ["playwright", "zod", "@ai-sdk/anthropic"],
  // bench: "@browserbasehq/stagehand" (3.7.5) and "stagehand-v4" (alias of 4.5.0) are the competitors under
  // test (benchmark only, never imported by product packages); "ai" + "@ai-sdk/anthropic" + "@browserbasehq/eve"
  // (Stagehand's v4 agent tools) run the v4 one; playwright drives/checks the shared browser.
  bench: [
    "playwright",
    "zod",
    "@browserbasehq/stagehand",
    "stagehand-v4",
    "@browserbasehq/eve",
    "ai",
    "@ai-sdk/anthropic",
    "vitest",
  ],
  // research: the shopping research CLI on top of the agent; "ai" for its one extraction call
  research: ["playwright", "zod", "ai", "@ai-sdk/anthropic"],
};
/** Allowed workspace packages per package; undefined = unrestricted. */
const workspaceRules = {
  core: [],
  memory: ["core"],
  decision: ["core"],
};
const playwrightAllowed = new Set(["perception", "vision", "agent", "bench", "research"]);
const isPlaywright = (name) =>
  name === "playwright" || name === "playwright-core" || name.startsWith("@playwright/");

const nodeBuiltins = new Set(builtinModules);

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(ts|tsx|mts|js|mjs)$/.test(entry)) out.push(p);
  }
  return out;
}

function packageName(spec) {
  const parts = spec.split("/");
  return spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

function importsOf(source) {
  const specs = [];
  const re = /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["']([^"']+)["']/g;
  for (const m of source.matchAll(re)) specs.push(m[1]);
  return specs;
}

const errors = [];

const isNodeBuiltin = (name) => name.startsWith("node:") || nodeBuiltins.has(name);
const isRelative = (name) => /^[./#]/.test(name);
const list = (allowed) => allowed.join(", ") || "none";

/** Returns a violation message for one import of `pkg`, or undefined when allowed. */
function violation(pkg, name, where) {
  if (isPlaywright(name) && !playwrightAllowed.has(pkg)) {
    return `${pkg}: ${where} uses playwright ("${name}"), only ${list([...playwrightAllowed])} may`;
  }
  if (name.startsWith(SCOPE)) {
    const allowed = workspaceRules[pkg];
    const target = name.slice(SCOPE.length);
    if (allowed && !allowed.includes(target) && target !== pkg) {
      return `${pkg}: ${where} depends on workspace package "${name}" (allowed: ${list(allowed)})`;
    }
    return undefined;
  }
  const allowed = externalRules[pkg];
  if (allowed && !allowed.includes(name)) {
    return `${pkg}: ${where} uses external "${name}" (allowed: ${list(allowed)})`;
  }
  return undefined;
}

function check(pkg, name, where) {
  if (isRelative(name) || isNodeBuiltin(name)) return;
  const message = violation(pkg, name, where);
  if (message) errors.push(message);
}

function checkManifest(pkg, dir) {
  const manifest = join(dir, "package.json");
  if (!existsSync(manifest)) return;
  const json = JSON.parse(readFileSync(manifest, "utf8"));
  for (const field of ["dependencies", "peerDependencies", "optionalDependencies"]) {
    for (const name of Object.keys(json[field] ?? {})) check(pkg, name, `package.json ${field}`);
  }
  // devDependencies may include tooling, but never playwright outside allowed packages.
  for (const name of Object.keys(json.devDependencies ?? {})) {
    if (isPlaywright(name)) check(pkg, name, "package.json devDependencies");
  }
}

function checkSources(pkg, src) {
  if (!existsSync(src)) return;
  for (const file of walk(src)) {
    const isTest = /\.test\.[mc]?[jt]sx?$/.test(file);
    for (const spec of importsOf(readFileSync(file, "utf8"))) {
      const name = packageName(spec);
      if (isTest && name === "vitest") continue;
      check(pkg, name, file.slice(root.length));
    }
  }
}

for (const pkg of readdirSync(pkgsDir)) {
  const dir = join(pkgsDir, pkg);
  if (!statSync(dir).isDirectory()) continue;
  checkManifest(pkg, dir);
  checkSources(pkg, join(dir, "src"));
}

if (errors.length > 0) {
  console.error("Dependency rule violations:\n" + errors.map((e) => `  - ${e}`).join("\n"));
  process.exit(1);
}
console.log("check-deps: ok");
