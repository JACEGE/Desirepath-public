import { describe, expect, it } from "vitest";
import type { RunRecord } from "../store/record.js";
import type { AheadCall, PlainHtml } from "./aheadCall.js";
import { renderAhead, summarizeAhead } from "./aheadReport.js";

const HTML: PlainHtml = { fetchMs: 100, needed: 2, held: 2, hasFirst: true, wordsShown: 1 };
const behindLink = (html: Partial<PlainHtml> = {}, more: Partial<AheadCall> = {}): AheadCall => ({
  way: "link",
  asks: "steps",
  seenMs: 0,
  toldMs: 1000,
  askedMs: 1600,
  planMs: 900,
  html: { ...HTML, ...html },
  ...more,
});
const elsewhere = (way: AheadCall["way"]): AheadCall => {
  const { html: _, ...call } = behindLink({}, { way });
  return call;
};
const run = (ahead: AheadCall[] | undefined, more: Partial<RunRecord> = {}): RunRecord =>
  ({ system: "desirepath", run: 1, ahead, ...more }) as unknown as RunRecord;

describe("what reading one page ahead would have brought", () => {
  it("counts the ways to a page and what its plain page held", () => {
    const calls = [
      behindLink(),
      behindLink({ held: 1 }),
      behindLink({ held: 1, hasFirst: false }),
      behindLink({ needed: 0, held: 0, hasFirst: false }, { asks: "verdict" }),
      behindLink({ needed: 0, held: 0, wordsShown: 0.5 }, { asks: "verdict" }),
      elsewhere("same"),
    ];
    expect(summarizeAhead([run(calls), run([])])).toMatchObject({
      runs: 2,
      calls: 6,
      ways: [
        { way: "link", n: 5 },
        { way: "other", n: 0 },
        { way: "known", n: 0 },
        { way: "script", n: 0 },
        { way: "same", n: 1 },
      ],
      steps: 3,
      withFirst: 2,
      withAll: 1,
      verdicts: 2,
      withText: 1,
      waitedMs: 6 * 900,
    });
  });

  it.each<{ what: string; call: Partial<AheadCall>; html: Partial<PlainHtml>; saved: number[] }>([
    { what: "the plan is asked for when the link is known", call: {}, html: {}, saved: [600, 900] },
    { what: "never more than it took", call: { askedMs: 9000 }, html: {}, saved: [900, 900] },
    {
      what: "nothing when the page came at once",
      call: { askedMs: 1000 },
      html: {},
      saved: [0, 700],
    },
    {
      what: "the page is read first",
      call: { toldMs: 0 },
      html: { fetchMs: 1100 },
      saved: [300, 300],
    },
    { what: "nothing without the control", call: {}, html: { hasFirst: false }, saved: [0, 0] },
  ])("saves time while the browser is busy: $what", ({ call, html, saved }) => {
    const steps = summarizeAhead([run([behindLink(html, call)])]);
    expect([steps.savedMs, steps.savedAtMostMs, steps.savedByVerdictsMs]).toEqual([...saved, 0]);
    const verdict = summarizeAhead([run([behindLink({}, { asks: "verdict" })])]);
    expect([verdict.savedMs, verdict.savedByVerdictsMs]).toEqual([0, 600]);
  });

  it("leaves out repeats, other systems and runs that were not measured", () => {
    const others = [run([behindLink()], { run: 2 }), run(undefined)];
    expect(summarizeAhead(others)).toMatchObject({ runs: 0, calls: 0 });
    expect(renderAhead(others)).toContain("No first runs");
  });

  it("says whether it is worth building, by share and by time", () => {
    const [good, bad] = [behindLink(), behindLink({ hasFirst: false, held: 0 })];
    expect(renderAhead([run([good, bad])])).toMatch(/first control.*1 of 2 \(50 %\)/);
    expect(renderAhead([run([good, bad])])).toMatch(/Worth building.*yes/);
    expect(renderAhead([run([good, bad, bad])])).toMatch(/Worth building.*no/);
    expect(renderAhead([run([good]), run([]), run([])])).toMatch(/Worth building.*no/);
    expect(renderAhead([run([elsewhere("same")])])).toMatch(/Worth building.*no/);
  });
});
