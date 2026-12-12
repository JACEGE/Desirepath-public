import type { LanguageModel, UserContent } from "ai";
import type {
  Candidate,
  DecidedBy,
  DecisionModel,
  DecisionRequest,
  DecisionResult,
  MarkedScreenshot,
} from "@desirepath/core";
import { candidateForMark } from "./markAnswer.js";
import { DECIDE_SYSTEM, VISION_SYSTEM, decideUserText, visionUserText } from "./prompts.js";
import { LlmChoiceSchema, LlmMarkSchema } from "./schemas.js";
import { askStructured } from "./structured.js";
import { selectCandidates } from "../selection/selectCandidates.js";

/** Candidates shown to the model unless configured otherwise. */
export const DEFAULT_MAX_CANDIDATES = 100;

export type LlmDecisionOptions = {
  model: LanguageModel;
  /**
   * Candidates shown to the model (default {@link DEFAULT_MAX_CANDIDATES}). Beyond it the most
   * relevant ones are chosen (see selectCandidates) and the model is told how many were left out;
   * those cannot be chosen.
   */
  maxCandidates?: number;
  /** Override the reported rung; default "vision" when a screenshot is sent, else "llm". */
  decidedBy?: DecidedBy;
};

/**
 * Rung 3: asks a Vercel AI SDK model to pick a candidate id. With a marked screenshot (rung 4) the
 * model answers the MARK NUMBER it sees instead, and the number is mapped to a candidate in code.
 */
export class LlmDecisionModel implements DecisionModel {
  private readonly maxCandidates: number;

  constructor(private readonly options: LlmDecisionOptions) {
    this.maxCandidates = options.maxCandidates ?? DEFAULT_MAX_CANDIDATES;
  }

  async decide(req: DecisionRequest, signal: AbortSignal): Promise<DecisionResult> {
    const { shown, omitted } = selectCandidates({
      goal: req.goal,
      history: req.history,
      candidates: req.candidates,
      limit: this.maxCandidates,
    });
    if (shown.length === 0) return { kind: "none", reason: "no candidates" };
    const decidedBy = this.options.decidedBy ?? (req.screenshot ? "vision" : "llm");
    const choice = req.screenshot
      ? await this.askMark(req, req.screenshot, shown, signal)
      : await this.askId(req, { shown, omitted }, signal);
    if ("reason" in choice) return choice;
    return { kind: "choice", ...choice, decidedBy };
  }

  private async askId(
    req: DecisionRequest,
    list: { shown: readonly Candidate[]; omitted: number },
    signal: AbortSignal,
  ) {
    const { shown, omitted } = list;
    const choice = await askStructured({
      model: this.options.model,
      schema: LlmChoiceSchema,
      system: DECIDE_SYSTEM,
      content: decideUserText({ goal: req.goal, candidates: shown, history: req.history, omitted }),
      signal,
    });
    if (choice.candidateId === null) return noneOf(choice.reason);
    if (!shown.some((c) => c.id === choice.candidateId)) {
      return noneOf(`LLM chose unknown candidate "${choice.candidateId}"`);
    }
    return { candidateId: choice.candidateId, confidence: choice.confidence };
  }

  private async askMark(
    req: DecisionRequest,
    screenshot: MarkedScreenshot,
    shown: readonly Candidate[],
    signal: AbortSignal,
  ) {
    const text = visionUserText({
      goal: req.goal,
      candidates: shown,
      marks: screenshot.marks,
      history: req.history,
    });
    const choice = await askStructured({
      model: this.options.model,
      schema: LlmMarkSchema,
      system: VISION_SYSTEM,
      content: [
        { type: "text", text },
        { type: "file", mediaType: "image/png", data: screenshot.png },
      ] satisfies UserContent,
      signal,
    });
    if (choice.mark === null) return noneOf(choice.reason);
    const candidate = candidateForMark(choice.mark, shown, screenshot.marks);
    if (!candidate) return noneOf(`vision answer "${choice.mark}" matches no mark`);
    return {
      candidateId: candidate.id,
      confidence: choice.confidence,
      ...(choice.element?.trim() ? { label: choice.element.trim().slice(0, 60) } : {}),
    };
  }
}

function noneOf(reason: string) {
  return { kind: "none" as const, reason };
}
