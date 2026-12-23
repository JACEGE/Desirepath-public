import type { Candidate } from "./candidate.js";
import type { DecidedBy, Goal } from "./decision.js";
import type { HistoryEntry } from "./history.js";
import type { Route } from "./route.js";
import type { StateFingerprint } from "./state.js";
import type { Transition, TransitionKey } from "./transition.js";

/** Minimal structural slice of a Playwright Frame, enough to perceive a child document. */
export interface FrameHandle {
  evaluate(script: string): Promise<unknown>;
  childFrames(): FrameHandle[];
  /** The <iframe> element that shows this frame, in the parent document. */
  frameElement(): Promise<{
    evaluate(probe: (element: unknown) => unknown): Promise<unknown>;
    dispose(): Promise<void>;
  }>;
}

/**
 * Minimal structural slice of a Playwright Page. Core never imports Playwright;
 * a real Page is assignable to this.
 */
export interface PageHandle {
  url(): string;
  title(): Promise<string>;
  /** Evaluate a JS expression/function source in the page and return its JSON-serializable result. */
  evaluate(script: string): Promise<unknown>;
  screenshot(options?: { fullPage?: boolean }): Promise<Uint8Array>;
  /** Absent = only the top document is perceived. */
  mainFrame?(): FrameHandle;
}

export type MarkedScreenshot = {
  png: Uint8Array;
  /** Mark number -> candidate id. */
  marks: Record<number, string>;
};

export interface Perceiver {
  perceive(page: PageHandle, signal: AbortSignal): Promise<Candidate[]>;
}

export interface GraphStore {
  upsertTransition(t: Transition): Promise<void>;
  outgoing(from: StateFingerprint): Promise<Transition[]>;
  recordOutcome(edge: TransitionKey, outcome: { ok: boolean; durationMs: number }): Promise<void>;
}

export interface RoutePlanner {
  /** Resolves to null (never throws) when no route exists. */
  plan(from: StateFingerprint, goal: Goal): Promise<Route | null>;
}

export type DecisionRequest = {
  goal: Goal;
  state: StateFingerprint;
  candidates: Candidate[];
  screenshot?: MarkedScreenshot;
  /** Most recent steps of the current run, oldest first. */
  history?: readonly HistoryEntry[];
};

export type DecisionResult =
  | {
      kind: "choice";
      candidateId: string;
      confidence: number;
      decidedBy: DecidedBy;
      /** Set by rungs that perceived on their own (vision): the chosen candidate when it is not in the request. */
      candidate?: Candidate;
      /** Vision: the model's own short description of the element it chose (shown in later history). */
      label?: string;
    }
  | { kind: "none"; reason: string };

export interface DecisionModel {
  decide(req: DecisionRequest, signal: AbortSignal): Promise<DecisionResult>;
}

/** What a ranker sees: the goal, the offered candidates and what the run already did (placeholders only). */
export type RankRequest = {
  goal: Goal;
  candidates: Candidate[];
  /** Most recent steps of the current run, oldest first. */
  history?: readonly HistoryEntry[];
};

export interface Ranker {
  score(req: RankRequest): Promise<Map<string, number>>;
}

export interface TextFiller {
  valueFor(field: Candidate, goal: Goal, variables: Record<string, string>): Promise<string>;
}
