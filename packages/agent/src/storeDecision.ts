import type { Candidate, DecisionRecord, Goal } from "@desirepath/core";
import type { DecisionRecorder, Logger } from "@desirepath/decision";
import type { Observation } from "./StateObserver.js";

/** Stores an LLM/ranker pick as ranker training data; failures are logged, never thrown. */
export async function storeDecision(
  recorder: DecisionRecorder | undefined,
  logger: Logger,
  args: {
    goal: Goal;
    observation: Observation;
    open: Candidate[];
    decision: { confidence: number; decidedBy: string };
    candidate: Candidate;
  },
): Promise<void> {
  const { decision } = args;
  if (!recorder || (decision.decidedBy !== "llm" && decision.decidedBy !== "ranker")) return;
  const record: DecisionRecord = {
    state: args.observation.state,
    goal: args.goal,
    candidates: args.open,
    chosenId: args.candidate.id,
    decidedBy: decision.decidedBy,
    confidence: decision.confidence,
  };
  await recorder.record(record).catch((error: unknown) => {
    logger.warn("could not store decision record", { error: String(error) });
  });
}
