import { existsSync } from "node:fs";
import { join } from "node:path";

/** `<repo>/.env`, resolved from this file (packages/agent/src/providers -> repo root). */
const REPO_ENV = join(new URL("../../../..", import.meta.url).pathname, ".env");

/**
 * Loads a dotenv file into process.env with node's built-in parser (no dotenv dependency).
 * Variables that are already set are NOT overridden; a missing file is fine. Returns whether a
 * file was loaded. Never logs values.
 */
export function loadEnvFile(path: string = REPO_ENV): boolean {
  if (!existsSync(path)) return false;
  process.loadEnvFile(path);
  return true;
}
