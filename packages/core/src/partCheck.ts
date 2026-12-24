import type { Candidate } from "./candidate.js";
import type { HistoryEntry } from "./history.js";
import type { PageEvidence } from "./plan.js";

/** What may count as proof that a part of the task was done. */
export type PartProof =
  /** Number of a done step, counted from 1. */
  { kind: "step"; step: number } | { kind: "page"; text: string };

/** A piece of a sentence of the task; alone it may not tell what it speaks about. */
export type TaskPart = {
  text: string;
  /** The rest of its sentence. */
  before: string;
  after: string;
};

export type PartCheckRequest = {
  /** The user's task as written, and the parts it was cut into. */
  task: string;
  parts: readonly TaskPart[];
  /** Steps of the current run, oldest first; failed ones included. */
  steps: readonly HistoryEntry[];
  /** Untrusted page content, as everything in `proofs` that quotes it. */
  page: PageEvidence;
  candidates: readonly Candidate[];
  proofs: readonly PartProof[];
};

/** Probabilities, which add up to about 1. */
export type PartFinding = {
  /** Its text. */
  part: string;
  /** Some proof shows that the part was done as asked. */
  shown: number;
  /** A step or the page shows that something else was done. */
  contradicted: number;
  /** Nothing shows it. */
  missing: number;
  /** The part asks for nothing: a condition, an alternative, a reason. */
  idle: number;
  /** The likeliest proof; for a contradicted part what it probably is about. */
  best: PartProof | undefined;
};

/** Holds every part of a task against what the run did and what the page says. */
export interface PartChecker {
  /** One finding per part, in their order. */
  check(req: PartCheckRequest, signal: AbortSignal): Promise<PartFinding[]>;
}
