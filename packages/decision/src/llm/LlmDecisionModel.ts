import type { LanguageModel, UserContent } from "ai";
import type {
  Candidate,
  DecidedBy,
  DecisionModel,
  DecisionRequest,
  DecisionResult,
} from "@desirepath/core";
import { DECIDE_SYSTEM, decideUserText } from "./prompts.js";
import { LlmChoiceSchema } from "./schemas.js";
import { askStructured } from "./structured.js";

export type LlmDecisionOptions = {
  model: LanguageModel;
  /** Candidates shown to the model (default 100); the rest cannot be chosen. */
  maxCandidates?: number;
  /** Override the reported rung; default "vision" when a screenshot is sent, else "llm". */
  decidedBy?: DecidedBy;
};

/** Rung 3 (and 4 with a marked screenshot): asks a Vercel AI SDK model to pick a candidate. */
export class LlmDecisionModel implements DecisionModel {
  private readonly maxCandidates: number;

  constructor(private readonly options: LlmDecisionOptions) {
    this.maxCandidates = options.maxCandidates ?? 100;
  }

  async decide(req: DecisionRequest, signal: AbortSignal): Promise<DecisionResult> {
    const shown = req.candidates.slice(0, this.maxCandidates);
    if (shown.length === 0) return { kind: "none", reason: "no candidates" };
    const choice = await askStructured({
      model: this.options.model,
      schema: LlmChoiceSchema,
      system: DECIDE_SYSTEM,
      content: this.userContent(req, shown),
      signal,
    });
    if (choice.candidateId === null) return { kind: "none", reason: choice.reason };
    if (!shown.some((c) => c.id === choice.candidateId)) {
      return { kind: "none", reason: `LLM chose unknown candidate "${choice.candidateId}"` };
    }
    return {
      kind: "choice",
      candidateId: choice.candidateId,
      confidence: choice.confidence,
      decidedBy: this.options.decidedBy ?? (req.screenshot ? "vision" : "llm"),
    };
  }

  private userContent(req: DecisionRequest, shown: readonly Candidate[]): UserContent {
    const text = decideUserText({
      goal: req.goal,
      candidates: shown,
      marks: req.screenshot?.marks,
      history: req.history,
    });
    if (!req.screenshot) return text;
    return [
      { type: "text", text },
      { type: "file", mediaType: "image/png", data: req.screenshot.png },
    ];
  }
}
