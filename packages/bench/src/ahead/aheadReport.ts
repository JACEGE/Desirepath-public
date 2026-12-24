import type { RunRecord } from "../store/record.js";
import { type AheadCall, type PlainHtml, WAYS } from "./aheadCall.js";

const JEV_MS = 200;
const ENOUGH_HELD = 0.4;
const ENOUGH_SAVED_MS = 300;
const SAME_TEXT = 0.9;

type Readable = AheadCall & { html: PlainHtml };

const WAY_NAMES: Record<AheadCall["way"], string> = {
  link: "behind a link, could be read ahead",
  other: "behind a form or a button",
  known: "a page this run had seen",
  script: "built by a script, no new document",
  same: "still the same page",
};

const isReadable = (call: AheadCall): call is Readable => call.html !== undefined;
const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

function savedMs(call: Readable, isBold: boolean): number {
  const { seenMs, toldMs, askedMs, planMs, html } = call;
  const readMs = seenMs + JEV_MS + html.fetchMs;
  const readyMs = (isBold ? readMs : Math.max(toldMs, readMs)) + planMs;
  return planMs - Math.min(planMs, Math.max(0, readyMs - askedMs));
}

const helps = ({ asks, html }: Readable): boolean =>
  asks === "steps" ? html.hasFirst : html.wordsShown >= SAME_TEXT;

export function summarizeAhead(records: readonly RunRecord[]) {
  const runs = records.filter((r) => r.run === 1 && r.ahead !== undefined);
  const calls = runs.flatMap((r) => r.ahead ?? []);
  const readable = calls.filter(isReadable);
  const steps = readable.filter((call) => call.asks === "steps");
  const verdicts = readable.filter((call) => call.asks === "verdict");
  return {
    runs: runs.length,
    calls: calls.length,
    ways: WAYS.map((way) => ({ way, n: calls.filter((call) => call.way === way).length })),
    steps: steps.length,
    withFirst: steps.filter(helps).length,
    withAll: steps.filter(({ html }) => html.held === html.needed).length,
    verdicts: verdicts.length,
    withText: verdicts.filter(helps).length,
    waitedMs: sum(calls.map((call) => call.planMs)),
    savedMs: sum(steps.filter(helps).map((call) => savedMs(call, false))),
    savedAtMostMs: sum(steps.filter(helps).map((call) => savedMs(call, true))),
    savedByVerdictsMs: sum(verdicts.filter(helps).map((call) => savedMs(call, false))),
  };
}

export function renderAhead(records: readonly RunRecord[]): string {
  const s = summarizeAhead(records);
  if (s.runs === 0) return "No first runs with this measurement in the file.";
  const share = (n: number, of: number): string =>
    of === 0 ? "none" : `${n} of ${of} (${Math.round((100 * n) / of)} %)`;
  const perRun = (ms: number): string => `${(ms / s.runs / 1000).toFixed(2)} s per run`;
  const isWorthIt = s.withFirst >= ENOUGH_HELD * s.steps && s.savedMs >= ENOUGH_SAVED_MS * s.runs;
  const rows: [string, string][] = [
    ["First runs measured", String(s.runs)],
    ["Plans after the first one", `${s.calls}, waited for ${perRun(s.waitedMs)}`],
    ...s.ways.map(({ way, n }): [string, string] => [`- ${WAY_NAMES[way]}`, share(n, s.calls)]),
    ["Next steps: the first control was in the HTML", share(s.withFirst, s.steps)],
    ["Next steps: all controls of the plan were in the HTML", share(s.withAll, s.steps)],
    ["Next steps: would have been saved, asked when the plan names the link", perRun(s.savedMs)],
    ["Next steps: at most, asked as soon as Jev guesses the link", perRun(s.savedAtMostMs)],
    ["Only asked whether it is done: the HTML said the same", share(s.withText, s.verdicts)],
    ["Only asked whether it is done: on top, unless Jev answers it", perRun(s.savedByVerdictsMs)],
    ["Worth building (from 40 % and 0.30 s per run)", isWorthIt ? "yes" : "no"],
  ];
  return [
    "| Reading one page ahead | |",
    "| --- | --- |",
    ...rows.map((r) => `| ${r.join(" | ")} |`),
  ].join("\n");
}
