import type {
  DoneProof,
  HistoryEntry,
  PartChecker,
  PartCheckRequest,
  PlanRequest,
} from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import type { RunHistory } from "../RunHistory.js";
import type { Observation } from "../StateObserver.js";
import type { Contradictions } from "../steps/Contradictions.js";
import { cutTask } from "./cutTask.js";
import { type Doubts, contradictions, lastingEvidence, weighProof } from "./doneEvidence.js";
import type { PageLog } from "./PageLog.js";
import { type PartVerdict, contradictedParts, weighFindings } from "./partDoubts.js";
import type { Seen } from "./partEvidence.js";
import { PartsAhead } from "./PartsAhead.js";
import { partProofs } from "./partProofs.js";
import type { Shown } from "./shown.js";

/** Claims without proof before the run ends, however much it does in between. */
const MAX_CLAIMS = 3;

export type Claim = {
  proof: readonly DoneProof[];
  /** The page the planner judged, and the page as it is now. */
  judged: Observation;
  now: Observation;
  history: Pick<RunHistory, "recent" | "all" | "hasLeft">;
};

export type ClaimVerdict =
  /** `evidence`: what a replay has to find again on the final page. */
  | { kind: "proved"; evidence: string[] }
  /** Proved, but odd enough that it must not be replayed. */
  | { kind: "doubtful" }
  | { kind: "again" }
  | { kind: "unproven"; reason: string };

type Weighed = Doubts & { proof: readonly DoneProof[] };

/** Decides whether the planner's "done" is believed, and keeps what it has to be told if not. */
export class ClaimCheck {
  private open: string[] = [];
  private rejected = 0;
  /** Claims turned down since the last step. */
  private inARow = 0;
  private checker: PartsAhead | undefined;

  constructor(
    private readonly parts: {
      task: string;
      pages: PageLog;
      /** What the planner is shown of a page, with every variable's value masked. */
      request: (observation: Observation, history: readonly HistoryEntry[]) => PlanRequest;
      /** Finds the proofs itself; without it, or once it fails, the planner has to name them. */
      checker?: PartChecker;
      contradictions: Contradictions;
      logger: Logger;
    },
  ) {
    this.checker = parts.checker && new PartsAhead(parts.checker);
  }

  /** What the planner has to know for its next answer. */
  get asks(): Required<Pick<PlanRequest, "doubts" | "bareDone">> {
    return { doubts: this.open, bareDone: this.checker !== undefined };
  }

  /** Asking quickly did not help. A planner that has to name all proofs is slow from the start. */
  get needsThought(): boolean {
    return this.inARow > (this.checker ? 1 : 0);
  }

  /** The planner went on working instead of claiming again. */
  workedOn(): void {
    this.open = [];
    this.inARow = 0;
  }

  /** The honest end when the planner neither proves its claim nor knows what else to do. */
  get reason(): string {
    return `done was claimed but not proved: ${this.open.join("; ")}`;
  }

  /** Asks about the parts while the planner is still thinking: its claim then finds the answer. */
  askAhead(now: Observation, done: readonly HistoryEntry[], signal: AbortSignal): void {
    this.checker?.ask(this.question(now, done), signal).catch(() => undefined);
  }

  async weigh(claim: Claim, signal: AbortSignal): Promise<ClaimVerdict> {
    const seen = this.look(claim);
    const asked = this.open.length > 0;
    const weighed = await this.weighParts(claim, { ...seen, asked }, signal);
    // The planner did not know that it had to prove anything.
    if (!weighed) return { kind: "again" };
    const { missing, odd, proof } = weighed;
    if (claim.history.hasLeft(claim.now.url)) {
      odd.push("you went back from this very page before, as from a wrong one");
    }
    if (missing.length + odd.length === 0) {
      return { kind: "proved", evidence: lastingEvidence(proof, seen.now) };
    }
    if (asked && missing.length === 0) return { kind: "doubtful" };
    this.open = [...missing, ...odd];
    this.rejected += 1;
    const last = this.needsThought || this.rejected >= MAX_CLAIMS;
    this.inARow += 1;
    return last ? { kind: "unproven", reason: this.reason } : { kind: "again" };
  }

  /** The parts of the task something else was done for, as things are now. Undefined = nobody can tell. */
  async contradicted(
    now: Observation,
    done: readonly HistoryEntry[],
    signal: AbortSignal,
  ): Promise<readonly string[] | undefined> {
    if (!this.checker) return undefined;
    try {
      await this.askParts(now, done, signal);
      return this.parts.contradictions.parts;
    } catch (error) {
      if (signal.aborted) throw error;
      this.parts.logger.warn("checking the parts of the task failed", { error: String(error) });
      return undefined;
    }
  }

  private look({ judged, now, history }: Claim): Seen {
    const { pages, request } = this.parts;
    const show = (observation: Observation): Shown => request(observation, []);
    const { atStart } = pages;
    const arrived = pages.firstSight(now.url);
    return {
      now: show(now),
      messages: show(judged).page.alerts ?? "",
      start: atStart && show(atStart),
      arrived: arrived && show(arrived),
      // Numbered as in the list the planner was shown.
      steps: request(judged, history.recent()).history,
    };
  }

  /** Undefined = the checker failed, and from now on the planner has to name the proofs. */
  private async weighParts(
    claim: Claim,
    seen: Seen & { asked: boolean },
    signal: AbortSignal,
  ): Promise<Weighed | undefined> {
    const { task, logger } = this.parts;
    if (!this.checker) return { ...weighProof(task, claim.proof, seen), proof: claim.proof };
    try {
      const { missing, odd, proof } = await this.findProofs(claim, seen, signal);
      const against = contradictions(task, seen, [...claim.proof, ...proof]);
      return { missing: [...missing, ...against.missing], odd: [...odd, ...against.odd], proof };
    } catch (error) {
      if (signal.aborted) throw error;
      logger.warn("checking the parts of the task failed", { error: String(error) });
      this.checker = undefined;
      this.workedOn();
      return undefined;
    }
  }

  private async findProofs(claim: Claim, seen: Seen, signal: AbortSignal): Promise<PartVerdict> {
    const { findings, steps } = await this.askParts(claim.now, claim.history.all(), signal);
    return weighFindings(this.parts.task, findings, { proof: claim.proof, steps, seen });
  }

  private question(now: Observation, done: readonly HistoryEntry[]): PartCheckRequest {
    const { task, request, pages } = this.parts;
    const { history: steps, page, candidates } = request(now, done);
    const start = pages.atStart && request(pages.atStart, []);
    const proofs = partProofs({ now: { page, candidates }, start, steps });
    return { task, parts: cutTask(task), steps, page, candidates, proofs };
  }

  private async askParts(now: Observation, done: readonly HistoryEntry[], signal: AbortSignal) {
    const question = this.question(now, done);
    const { steps } = question;
    const findings = (await this.checker?.check(question, signal)) ?? [];
    this.parts.contradictions.noteParts(contradictedParts(findings, steps), done.length);
    return { findings, steps };
  }
}
