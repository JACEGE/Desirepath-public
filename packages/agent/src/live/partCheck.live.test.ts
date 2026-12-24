import type { PlanRequest } from "@desirepath/core";
import { JevClient, JevPartChecker } from "@desirepath/decision";
import { describe, expect, it } from "vitest";
import { Contradictions } from "../steps/Contradictions.js";
import { ClaimCheck } from "../done/ClaimCheck.js";
import { PageLog } from "../done/PageLog.js";
import type { Observation } from "../StateObserver.js";
import { type ClaimCase, seenIn } from "../testing/claims/claimCase.js";
import { IMPLIED_A } from "../testing/claims/impliedA.js";
import { IMPLIED_B } from "../testing/claims/impliedB.js";
import { VARIED_A } from "../testing/claims/variedA.js";
import { VARIED_B } from "../testing/claims/variedB.js";
import { VARIED_C } from "../testing/claims/variedC.js";
import { VARIED_D } from "../testing/claims/variedD.js";

const key = process.env["TYPESAFE_API_KEY"];
const live = Boolean(key) && process.env["DESIREPATH_LIVE"] === "1";

/** What a bare "done" at the end of this run leads to. */
async function firstVerdict(of: Omit<ClaimCase, "done">): Promise<string> {
  const { start, now, steps } = seenIn({ ...of, done: [] });
  const observe = (shown: typeof now): Observation => ({
    url: shown.page.url,
    state: { version: 2, origin: "", hash: "" },
    candidates: shown.candidates as Observation["candidates"],
    page: shown.page,
  });
  const pages = new PageLog();
  pages.note(observe(start ?? now));
  const check = new ClaimCheck({
    task: of.task,
    pages,
    request: ({ page, candidates }, history) =>
      ({ task: of.task, page, candidates, variableNames: [], history }) as PlanRequest,
    checker: new JevPartChecker({
      client: new JevClient({ apiKey: key ?? "", timeoutMs: 10_000 }),
    }),
    contradictions: new Contradictions(),
    logger: {
      warn: (message, data) => process.stdout.write(`${message} ${String(data?.["error"])}\n`),
    },
  });
  const history = { recent: () => [...steps], all: () => steps, hasLeft: () => false };
  const seen = observe(now);
  const claim = { proof: [], judged: seen, now: seen, history };
  return (await check.weigh(claim, new AbortController().signal)).kind;
}

describe.skipIf(!live)("the part check with the real model", () => {
  it("believes most runs that went well at once, and hardly any that went wrong", async () => {
    const varied = [...VARIED_A, ...VARIED_B, ...VARIED_C, ...VARIED_D];
    const cases = [...varied, ...IMPLIED_A, ...IMPLIED_B];
    const doubted: string[] = [];
    const believed: string[] = [];
    for (const { wrong, ...right } of cases) {
      if ((await firstVerdict(right)) !== "proved") doubted.push(right.name);
      for (const variant of wrong) {
        const verdict = await firstVerdict({ ...right, ...variant });
        if (verdict === "proved") believed.push(`${right.name}: ${variant.name}`);
      }
    }
    process.stdout.write(`doubted: ${doubted.join("; ")}\nbelieved: ${believed.join("; ")}\n`);
    // Known: a forwarded and archived newsletter instead of the invoice of the same sender, a book
    // that was not brought back, an order left in the basket, and now and then a return ticket.
    expect(believed.length).toBeLessThanOrEqual(4);
    expect(doubted.length).toBeLessThanOrEqual(cases.length / 4);
  }, 120_000);
});
