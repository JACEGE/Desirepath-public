import type { DoneProof, HistoryEntry, PartFinding, PartProof } from "@desirepath/core";
import type { Doubts } from "./doneEvidence.js";
import { stepText } from "./doneSteps.js";
import { asksForOrder, listedValues } from "./order.js";
import { type Seen, orderWeakness, weakness } from "./partEvidence.js";
import { type Shown, whereShown } from "./shown.js";
import { clausesOf, saysNothingToDo } from "./taskParts.js";
import { contentWords, countShared } from "./words.js";

/**
 * Measured on recorded and written runs (docs/decisions/012). A part is settled when it is shown, or
 * asks for nothing, with SETTLED: wishes that were passed over reached 0.58 in one of the two, though
 * up to 0.85 in both together. The same question answers up to 0.15 differently each time. In between
 * the planner may settle it with a proof that code can check; below HOPELESS its word is not enough.
 */
const SETTLED = 0.7;
const HOPELESS = 0.25;
const IDLE_ENOUGH = 0.6;
const MAX_ECHO = 80;

export type PartVerdict = Doubts & {
  /** What proves the parts that are settled. */
  proof: DoneProof[];
};

type Claimed = { proof: readonly DoneProof[]; steps: readonly HistoryEntry[]; seen: Seen };

/** Weighs what the part checker found, with the proofs the planner gave for what was in doubt. */
export function weighFindings(
  task: string,
  findings: readonly PartFinding[],
  claimed: Claimed,
): PartVerdict {
  // Values tell more about an order than words do.
  const orders = clausesOf(task).filter(asksForOrder);
  const verdict = weighOrders(orders, claimed);
  const plain = withoutOrders(orders, findings);
  const open = plain.filter((f) => !isSettled(f));
  for (const { part, shown, idle, best } of plain.filter(isSettled)) {
    if (best?.kind !== "page" || shown <= idle) continue;
    verdict.proof.push({ part, shownBy: trimmed(part, best.text, claimed.seen.start) });
  }
  for (const finding of open) {
    const settled = settle(finding, proofsFor(finding, open, claimed.proof), claimed.seen);
    if (settled === "idle") verdict.odd.push(`${echo(finding.part)} was taken to ask for nothing`);
    else if (settled) verdict.proof.push(settled);
    else verdict.missing.push(doubtAbout(finding, claimed.steps));
  }
  return verdict;
}

const withoutOrders = (orders: readonly string[], findings: readonly PartFinding[]) =>
  findings.filter(
    ({ part }) => !(asksForOrder(part) && orders.some((wish) => wish.includes(part))),
  );

/**
 * Whether the findings alone settle every part; nobody is there to ask about a doubt. `inOrder` = the
 * values of the order the task asks for were compared already.
 */
export function allSettled(
  task: string,
  findings: readonly PartFinding[],
  inOrder: boolean,
): boolean {
  const orders = inOrder ? clausesOf(task).filter(asksForOrder) : [];
  return findings.length > 0 && withoutOrders(orders, findings).every(isSettled);
}

/** Parts something else was surely done for: here the planner's word is not enough. */
export function contradictedParts(
  findings: readonly PartFinding[],
  steps: readonly HistoryEntry[],
): string[] {
  return findings
    .filter((f) => !asksForOrder(f.part) && isHopeless(f) && f.contradicted > f.missing)
    .map((f) => doubtAbout(f, steps));
}

function weighOrders(orders: readonly string[], { proof, seen }: Claimed): PartVerdict {
  const doubts = orders.map((wish) => orderWeakness(wish, proof, seen));
  const values = proof.filter((p) => listedValues(p.shownBy).length > 1);
  return {
    missing: doubts.filter((doubt) => doubt !== undefined),
    odd: [],
    proof: orders.length > 0 ? values : [],
  };
}

/** What the planner's word is worth for a part that is in doubt. */
function settle(
  finding: PartFinding,
  proofs: readonly DoneProof[],
  seen: Seen,
): DoneProof | "idle" | undefined {
  if (isHopeless(finding)) return undefined;
  const good = proofs.find((p) => !saysNothingToDo(p.shownBy) && weakness(p, seen) === undefined);
  if (good) return good;
  const remark = finding.idle > IDLE_ENOUGH && proofs.some((p) => saysNothingToDo(p.shownBy));
  return remark ? "idle" : undefined;
}

/** Half shown and half a mere remark is no answer: often a wish that only tells what is the case now. */
const isSettled = (f: PartFinding): boolean => Math.max(f.shown, f.idle) >= SETTLED;

const isHopeless = (f: PartFinding): boolean => f.shown + f.idle < HOPELESS;

/** The planner words a part in its own way; the only answer to the only question needs no match. */
function proofsFor(
  { part }: PartFinding,
  open: readonly PartFinding[],
  proof: readonly DoneProof[],
): readonly DoneProof[] {
  if (open.length === 1 && proof.length === 1) return proof;
  const words = contentWords(part);
  return proof.filter((p) => countShared(words, p.part) * 2 >= Math.max(1, words.length));
}

function doubtAbout(finding: PartFinding, steps: readonly HistoryEntry[]): string {
  const { part, contradicted, missing, best } = finding;
  if (contradicted <= missing) return `nothing shows that this was done: ${echo(part)}`;
  if (finding.shown > contradicted && best) {
    return `not certain that ${echo(part)} was done as asked: if ${describe(best, steps)} shows it, name that as the proof`;
  }
  const about = best && ` (look at ${describe(best, steps)})`;
  return `something else than ${echo(part)} seems to have been done${about ?? ""}`;
}

function describe(proof: PartProof, steps: readonly HistoryEntry[]): string {
  if (proof.kind === "page") return `the page text ${echo(proof.text)}`;
  const step = steps[proof.step - 1];
  return `the done step ${echo(step ? stepText(step) : "")}`;
}

const echo = (text: string): string => JSON.stringify(text.slice(0, MAX_ECHO));

/**
 * The words of a page text that are about the part: what stands around them may be different next time.
 * All of it when a single word would be left, or what the page said before the run, too.
 */
function trimmed(part: string, text: string, start: Shown | undefined): string {
  const words = text.split(/\s+/);
  const about = contentWords(part);
  const isAbout = (word: string) => countShared(contentWords(word), part) > 0;
  const kept = words.slice(words.findIndex(isAbout), words.findLastIndex(isAbout) + 1).join(" ");
  const tells = countShared(about, kept) > 1 && !(start && whereShown(start, kept));
  return tells ? kept : text;
}
