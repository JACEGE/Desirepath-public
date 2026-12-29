import { chromium } from "playwright";
import "../../../scripts/register.mjs";

const { Agent, createDefaultDeps, loadEnvFile } = await import("../src/index.ts");

const [url, task, ...options] = process.argv.slice(2);
if (!url || !task) {
  console.error('usage: pnpm try <url> "<task>" [--show] [name=value ...]');
  process.exit(1);
}
const variables = Object.fromEntries(
  options.filter((option) => option.includes("=")).map((option) => option.split(/=(.*)/s, 2)),
);

loadEnvFile();
const { deps } = createDefaultDeps({ env: process.env });
const browser = await chromium.launch({ headless: !options.includes("--show") });
try {
  const page = await browser.newPage();
  await page.goto(url);
  const started = performance.now();
  const result = await new Agent(page, { variables }, deps).run(task);
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.log(`${result.success ? "done" : "not done"} in ${seconds} s: ${result.reason}`);
  console.log(`steps ${result.steps}, Haiku calls ${result.llmCalls}, now on ${page.url()}`);
  process.exitCode = result.success ? 0 : 1;
} finally {
  await browser.close();
}
