import type { Page } from "playwright";
import { Agent } from "../Agent.js";
import type { ConfirmFn } from "../irreversible.js";
import type { RunResult } from "../RunResult.js";
import { createDefaultDeps, type ProviderEnv } from "../providers/index.js";

export type DemoScenario = {
  name: string;
  /** Page under fixtures/pages. */
  page: string;
  goal: string;
  /** The goal check for this page (an LLM judge is used when omitted). */
  isDone?: (page: Page) => Promise<boolean>;
  /** Run 2 may call a model: a moved irreversible visual control is never replayed blindly (ADR 008). */
  replayMayAskModel?: boolean;
  /** Irreversible-action policy of this scenario; denied by default when omitted. */
  confirm?: ConfirmFn;
};

export const SCENARIOS: readonly DemoScenario[] = [
  {
    name: "login",
    page: "login.html",
    goal: "log in",
    isDone: (p) => p.getByRole("button", { name: "Log out" }).isVisible(),
  },
  {
    name: "login-modal (LLM goal judge)",
    page: "login-modal.html",
    goal: "log in",
  },
  {
    name: "spa-tabs: open orders",
    page: "spa-tabs.html",
    goal: "open orders",
    isDone: (p) => p.getByRole("button", { name: "Track order" }).isVisible(),
  },
  {
    // Canvas-only UI: rungs 1-3 have nothing to work with, so this exercises rung 4 (vision, needs the
    // UI-DETR ONNX model). Run 2 must replay the stored xy edges with 0 model calls.
    name: "canvas-editor (vision)",
    page: "canvas-editor.html",
    goal: "draw a red rectangle and save",
    isDone: (p) => p.evaluate("window.__result?.saved === true").then(Boolean),
  },
  {
    // Mixed page: a DOM form (name, email, a decoy "Continue" link) plus a "Pay now" button inside an
    // iframe DOM perception cannot enter. Needs the UI-DETR ONNX model: hybrid perception adds the button
    // as a visual candidate (docs/decisions/007-hybrid-perception.md). Same-origin frame here; the tests use
    // a cross-origin one. Run 2 must replay with 0 model calls (the detector runs once, for the xy edge).
    name: "mixed-checkout (hybrid perception)",
    page: "mixed-checkout.html",
    goal: "fill in name and email and pay",
    isDone: (p) => p.evaluate("window.__result?.paid === true").then(Boolean),
    // The pay button is inside the iframe, so the gate relies on what OCR or the model read on it.
    // Allow only a click on a control that says "pay" (docs/decisions/008, 009).
    confirm: async (a) =>
      a.kind === "click" && /\bpay\b/i.test(a.target.visibleText ?? a.target.label ?? ""),
    replayMayAskModel: true,
  },
];

export type DemoRow = { run: number; scenario: string; jevCalls: number; result: RunResult };

const q = (xs: readonly number[], p: number): number => {
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
};

/** One printable line per run; never contains key values. */
export function formatRow({ run, scenario, jevCalls, result }: DemoRow): string {
  const m = result.metrics;
  const rungs = Object.entries(m.byRung)
    .map(([name, n]) => `${name}=${n}`)
    .join(",");
  return [
    `${scenario} #${run}: ${result.success ? "OK" : "FAIL"} (${result.reason})`,
    `steps=${m.steps} llmCalls=${m.llmCalls} jevCalls=${jevCalls} byRung{${rungs}}`,
    `step ms p50=${q(m.stepMs, 0.5)} p95=${q(m.stepMs, 0.95)} total=${m.durationMs}ms`,
    result.recoveries > 0 ? `recoveries=${result.recoveries}` : "",
    m.recordedSteps === null ? "" : `recorded=${m.recordedSteps} saved=${m.savedSteps}`,
  ]
    .filter(Boolean)
    .join(" | ");
}

/**
 * Runs each scenario twice with real providers against a fresh temp DB: run 1 learns (rungs 2-4),
 * run 2 should replay from the graph with 0 LLM calls.
 */
export async function runDemo(args: {
  env: ProviderEnv;
  baseUrl: string;
  dbDir: string;
  newPage: () => Promise<Page>;
  report: (line: string) => void;
}): Promise<DemoRow[]> {
  const rows: DemoRow[] = [];
  // DESIREPATH_SCENARIO=<substring> runs only the matching scenarios (e.g. "mixed-checkout").
  const only = args.env["DESIREPATH_SCENARIO"];
  for (const s of SCENARIOS.filter((x) => !only || x.name.includes(only))) {
    const logger = {
      warn: (m: string, data?: Record<string, unknown>) =>
        args.report(`warn: ${m}${data ? ` ${JSON.stringify(data)}` : ""}`),
    };
    const defaults = createDefaultDeps({ env: args.env, logger });
    const config = {
      dbPath: `${args.dbDir}/${s.name.replace(/\W+/g, "-")}.db`,
      // stand-in credentials for the fixture login form
      variables: { name: "Demo User", email: "demo@example.com", password: "demo-password" },
    };
    for (const run of [1, 2]) {
      const page = await args.newPage();
      await page.goto(`${args.baseUrl}/${s.page}`);
      const before = defaults.usage.jevCalls;
      const agent = new Agent(page, config, {
        ...defaults.deps,
        isDone: s.isDone,
        confirm: s.confirm,
        logger,
      });
      const result = await agent.run(s.goal);
      agent.close();
      const row = { run, scenario: s.name, jevCalls: defaults.usage.jevCalls - before, result };
      rows.push(row);
      args.report(formatRow(row));
    }
  }
  return rows;
}
