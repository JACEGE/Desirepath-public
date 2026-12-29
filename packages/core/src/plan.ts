import { z } from "zod";
import type { Candidate } from "./candidate.js";
import { DecidedBySchema, type Goal } from "./decision.js";
import type { HistoryEntry } from "./history.js";
import type { StepObjection } from "./stepCheck.js";

/** What the page says besides its controls. Untrusted page content; never holds input values. */
export const PageEvidenceSchema = z.object({
  url: z.string(),
  title: z.string(),
  /** Visible text, whitespace collapsed and capped (messages, headings, table cells). */
  text: z.string(),
  /** Hash of the uncapped visible text: tells that a step changed content no control shows. */
  digest: z.string(),
  /** What the page's alert and status messages say; part of `text`, too. */
  alerts: z.string().optional(),
  /** A dialog that is open on the page: what it says, and how many buttons it offers. */
  dialog: z.object({ text: z.string(), buttons: z.number() }).optional(),
  /** Choices the page shows but does not offer now ("Room 12 (radio)"). */
  unavailable: z.array(z.string()).optional(),
  /** HTTP status of the document, when the browser knows it. */
  status: z.number().optional(),
});
export type PageEvidence = z.infer<typeof PageEvidenceSchema>;

/** One intended action. At most one of `variable` and `text` is set, and only for fill/select/wait. */
export const PlanStepSchema = z.object({
  /** Candidate on the current page; null = expected on a later page, found by `target` there. */
  candidateId: z.string().nullable(),
  /**
   * `back` = the browser's back button, away from a wrong page; its target is only a description.
   * `open` = go to the address in `target`. `wait` = until `text` is there, without one until the page is quiet.
   */
  kind: z.enum(["click", "fill", "select", "press", "back", "open", "wait"]),
  /** Visible name or short description of the element ("Checkout button"). */
  target: z.string().min(1),
  /** NAME of a variable, perhaps one a model made up; a value is never shown to a model. */
  variable: z.string().optional(),
  /** Literal text to type, option to choose, or what to wait for. */
  text: z.string().optional(),
});
export type PlanStep = z.infer<typeof PlanStepSchema>;

export type PlanRequest = {
  /** The user's goal exactly as written (the normalized Goal is only a graph key). */
  task: string;
  page: PageEvidence;
  candidates: readonly Candidate[];
  variableNames: readonly string[];
  /** Steps of the current run, oldest first. */
  history: readonly HistoryEntry[];
  /** The page has controls that no candidate stands for (a canvas, an embedded component). */
  unlisted?: boolean;
  /** The run is stuck: spend more time on this plan. */
  careful?: boolean;
  /** Others check the parts of the task: a "done" needs no proof but for what `doubts` name. */
  bareDone?: boolean;
  /** Why the planner's last "done" was not believed. */
  doubts?: readonly string[];
  /** Planned steps that seem wrong, until that is settled. */
  objections?: readonly StepObjection[];
  /** Parts of the task something else was done for, as a check found `stepsSince` steps ago. */
  contradicted?: { parts: readonly string[]; stepsSince: number };
};

/** Words of the page or of a done step that show one part of the task is done; empty = none found. */
export type DoneProof = { part: string; shownBy: string };

export type PlanResult = {
  /** The goal is already achieved; `steps` is empty then. */
  done: boolean;
  /** Backs `done`: one entry per part of the task. */
  proof?: DoneProof[];
  /** In order. Empty and not done = the planner sees no way forward. */
  steps: PlanStep[];
  /** Nothing of the task is left once these steps are done, as far as the planner can foresee. */
  complete?: boolean;
  reason: string;
};

/** Plans as many steps as can be foreseen with one model call. */
/** The plan that was asked for ahead, for a request that reads the same to the model; else undefined. */
export type AskedAhead = (req: PlanRequest) => Promise<PlanResult> | undefined;

export interface Planner {
  plan(req: PlanRequest, signal: AbortSignal): Promise<PlanResult>;
  /** Puts a question that will most likely come up soon. */
  ahead?(req: PlanRequest, signal: AbortSignal): AskedAhead;
}

export type GroundRequest = {
  step: PlanStep;
  goal: Goal;
  candidates: readonly Candidate[];
  history: readonly HistoryEntry[];
};

export const GroundingSchema = z.object({
  candidateId: z.string(),
  confidence: z.number().min(0).max(1),
  decidedBy: DecidedBySchema,
});
export type Grounding = z.infer<typeof GroundingSchema>;

/** Finds the element a planned step means on the page that is open now; null = plan again. */
export interface StepGrounder {
  ground(req: GroundRequest, signal: AbortSignal): Promise<Grounding | null>;
}
