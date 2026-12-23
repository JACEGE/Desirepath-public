import type { DoneProof, HistoryEntry, PlanRequest } from "@desirepath/core";
import type { RunHistory } from "../RunHistory.js";
import type { Observation } from "../StateObserver.js";
import { lastingEvidence, weighProof } from "./doneEvidence.js";
import type { PageLog } from "./PageLog.js";
import type { Shown } from "./shown.js";

/** Claims without proof before the run ends, however much it does in between. */
const MAX_CLAIMS = 3;

export type Claim = {
  proof: readonly DoneProof[];
  /** The page the planner judged, and the page as it is now. */
  judged: Observation;
  now: Observation;
  history: Pick<RunHistory, "recent" | "hasLeft">;
};

export type ClaimVerdict =
  /** `evidence`: what a replay has to find again on the final page. */
  | { kind: "proved"; evidence: string[] }
  /** Proved, but odd enough that it must not be replayed. */
  | { kind: "doubtful" }
  | { kind: "again" }
  | { kind: "unproven"; reason: string };

/** Decides whether the planner's "done" is believed, and keeps what it has to be told if not. */
export class ClaimCheck {
  private open: string[] = [];
  private rejected = 0;

  constructor(
    private readonly parts: {
      task: string;
      pages: PageLog;
      /** What the planner is shown of a page, with every variable's value masked. */
      request: (observation: Observation, history: readonly HistoryEntry[]) => PlanRequest;
    },
  ) {}

  /** Why the last claim was not believed; empty once new steps ran. */
  get doubts(): readonly string[] {
    return this.open;
  }

  /** The planner went on working instead of claiming again. */
  workedOn(): void {
    this.open = [];
  }

  /** The honest end when the planner neither proves its claim nor knows what else to do. */
  get reason(): string {
    return `done was claimed but not proved: ${this.open.join("; ")}`;
  }

  weigh(claim: Claim): ClaimVerdict {
    const { task, pages, request } = this.parts;
    const show = (observation: Observation): Shown => request(observation, []);
    const now = show(claim.now);
    const asked = this.open.length > 0;
    const { atStart } = pages;
    const arrived = pages.firstSight(claim.now.url);
    const { missing, odd } = weighProof(task, claim.proof, {
      now,
      messages: show(claim.judged).page.alerts ?? "",
      start: atStart && show(atStart),
      arrived: arrived && show(arrived),
      // Numbered as in the list the planner was shown.
      steps: request(claim.judged, claim.history.recent()).history,
      asked,
    });
    if (claim.history.hasLeft(claim.now.url)) {
      odd.push("you went back from this very page before, as from a wrong one");
    }
    if (missing.length + odd.length === 0) {
      return { kind: "proved", evidence: lastingEvidence(claim.proof, now) };
    }
    if (asked && missing.length === 0) return { kind: "doubtful" };
    this.open = [...missing, ...odd];
    this.rejected += 1;
    const last = asked || this.rejected >= MAX_CLAIMS;
    return last ? { kind: "unproven", reason: this.reason } : { kind: "again" };
  }
}
