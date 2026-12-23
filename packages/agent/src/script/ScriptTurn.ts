import type { Goal, ScriptAnswer, ScriptAttempt, ScriptLine, Scripter } from "@desirepath/core";
import type { Logger } from "@desirepath/decision";
import type { RunHistory } from "../RunHistory.js";
import type { LoopOutcome } from "../RunResult.js";
import type { Observation } from "../StateObserver.js";
import type { TraceRecorder } from "../TraceRecorder.js";
import { formatNotes, pageOutline } from "./pageOutline.js";
import type { ScriptRun, ScriptRunner } from "./ScriptRunner.js";
import type { ScriptStepParts } from "./ScriptStep.js";

/** One script and two corrections for one stuck step. */
const MAX_SCRIPTS = 3;

export type ScriptTurnParts = Pick<ScriptStepParts, "page" | "mask" | "variables" | "task"> & {
  scripter: Scripter;
  runner: Pick<ScriptRunner, "run">;
  /** Shared by all turns of a run. */
  budget: { left: number };
  logger: Logger;
};

export type ScriptTurnArgs = {
  goal: Goal;
  /** The step that does not work, and why. */
  trouble: string;
  observation: Observation;
  history: RunHistory;
  trace: TraceRecorder;
  taken: number;
  maxSteps: number;
};

/** `helped` = the page moved on, so the planner should look again. */
export type ScriptOutcome = LoopOutcome & { final: Observation; helped: boolean };

type Progress = {
  steps: number;
  llmCalls: number;
  helped: boolean;
  final: Observation;
  denied: boolean;
  attempts: ScriptAttempt[];
};

/** Lets the model write a script for a stuck step, shows it what came of it, and lets it correct itself. */
export class ScriptTurn {
  constructor(private readonly parts: ScriptTurnParts) {}

  /** A script needs something in the DOM to work on; pixels are the vision rung's. */
  canTry({ candidates }: Observation): boolean {
    return this.parts.budget.left > 0 && candidates.some((c) => c.source === "dom");
  }

  async run(args: ScriptTurnArgs, signal: AbortSignal): Promise<ScriptOutcome> {
    const earlier = args.trace.transitions.length;
    const now: Progress = {
      steps: 0,
      llmCalls: 0,
      helped: false,
      final: args.observation,
      denied: false,
      attempts: [],
    };
    let going = true;
    while (going && now.attempts.length < MAX_SCRIPTS && this.parts.budget.left > 0) {
      const answer = await this.ask(args, now, signal);
      going = answer !== undefined && (await this.follow(args, answer, now, signal));
    }
    const { steps, llmCalls, helped, final, denied } = now;
    return {
      steps,
      llmCalls,
      helped,
      final,
      success: false,
      stuck: !denied,
      reason: denied ? "irreversible action denied" : `stuck on a step: ${args.trouble}`,
      transitions: args.trace.transitions.slice(earlier),
    };
  }

  /** Carries out an answer; true = the model should see what came of it and write another one. */
  private async follow(
    args: ScriptTurnArgs,
    answer: ScriptAnswer,
    now: Progress,
    signal: AbortSignal,
  ): Promise<boolean> {
    if (answer.kind === "none") return false;
    if (answer.kind === "refused") {
      this.parts.logger.warn("script refused", { why: answer.why });
      now.attempts.push({ script: answer.script, result: `Nothing ran. ${answer.why}` });
      return true;
    }
    const { lines } = answer;
    const { taken, maxSteps, ...run } = args;
    const left = { taken: taken + now.steps, maxSteps: maxSteps - now.steps };
    const ran = await this.parts.runner.run(
      { ...run, ...left, lines, observation: now.final },
      signal,
    );
    now.steps += ran.steps;
    now.final = ran.observation;
    now.helped ||= ran.progress;
    now.denied = ran.end === "denied";
    now.attempts.push({ script: lines.map((l) => l.source).join("\n"), result: resultOf(ran) });
    if (now.denied || now.steps >= maxSteps) return false;
    return ran.end === "failed" || !ran.progress || endsLooking(lines);
  }

  private async ask(
    args: ScriptTurnArgs,
    now: Progress,
    signal: AbortSignal,
  ): Promise<ScriptAnswer | undefined> {
    const { page, mask, variables, task, budget, scripter, logger } = this.parts;
    const outline = await pageOutline(page, args.trouble, mask);
    budget.left -= 1;
    now.llmCalls += 1;
    const request = {
      task,
      trouble: mask.text(args.trouble),
      url: mask.text(now.final.url),
      outline: outline + formatNotes(now.final.candidates, mask),
      variableNames: Object.keys(variables),
      history: args.history.recent().map((h) => ({
        ...h,
        name: mask.text(h.name),
        ...(h.context === undefined ? {} : { context: mask.text(h.context) }),
      })),
      attempts: now.attempts,
    };
    try {
      return await scripter.write(request, signal);
    } catch (error) {
      if (signal.aborted) throw error;
      logger.warn("writing a script failed", { error: String(error) });
      return undefined;
    }
  }
}

/** The model asked to see something: it has not said yet what to do with it. */
const endsLooking = (lines: readonly ScriptLine[]): boolean =>
  ["outline", "readText", "readValue"].includes(lines.at(-1)?.call.do ?? "");

function resultOf(ran: ScriptRun): string {
  const idle = ran.end === "ran" && ran.steps > 0 && !ran.progress;
  return idle ? `${ran.result}\nAll lines ran, but nothing on the page changed.` : ran.result;
}
