import type { Goal, ScriptAct, ScriptLine } from "@desirepath/core";
import { OperationAbortedError } from "@desirepath/core";
import { INSPECT_ELEMENT, InspectedElementSchema } from "@desirepath/perception";
import type { RunHistory } from "../RunHistory.js";
import type { Observation } from "../StateObserver.js";
import type { TraceRecorder } from "../TraceRecorder.js";
import { findOne, locatorOf, waitForMatch } from "./findElement.js";
import { outlineOf } from "./pageOutline.js";
import { ScriptError } from "./ScriptError.js";
import { ScriptStep, type ScriptStepParts } from "./ScriptStep.js";

const MAX_READ = 3_000;

export type ScriptRunArgs = {
  goal: Goal;
  lines: readonly ScriptLine[];
  observation: Observation;
  history: RunHistory;
  trace: TraceRecorder;
  /** Steps the run already took, and how many more it may take. */
  taken: number;
  maxSteps: number;
};

export type ScriptRun = {
  end: "ran" | "failed" | "denied";
  observation: Observation;
  steps: number;
  progress: boolean;
  /** What came of each line, for the model. Holds no variable's value. */
  result: string;
};

/** What a line gave; `to` is set when it acted. */
type LineResult = { said: string; to?: Observation; progress?: boolean };

const isActing = (line: ScriptLine): line is ScriptLine & { call: ScriptAct } =>
  !["outline", "readText", "readValue", "wait", "scroll"].includes(line.call.do);

/** Carries out a parsed script line by line, up to the first line that does not work. */
export class ScriptRunner {
  private readonly step: ScriptStep;

  constructor(private readonly parts: ScriptStepParts) {
    this.step = new ScriptStep(parts);
  }

  async run(args: ScriptRunArgs, signal: AbortSignal): Promise<ScriptRun> {
    const run: ScriptRun = {
      end: "ran",
      observation: args.observation,
      steps: 0,
      progress: false,
      result: "",
    };
    const said: string[] = [];
    for (const [i, line] of args.lines.entries()) {
      try {
        const done = await this.line(args, line, run.steps, signal);
        if (done === "denied") return { ...run, end: "denied" };
        said.push(`line ${i + 1} ok: ${done.said}`);
        if (!done.to) continue;
        run.steps += 1;
        run.observation = done.to;
        run.progress ||= done.progress === true;
      } catch (error) {
        if (signal.aborted || error instanceof OperationAbortedError) throw error;
        const why = error instanceof ScriptError ? error.message : "the page changed meanwhile";
        said.push(`line ${i + 1} failed: ${why}. The lines after it did not run.`);
        run.end = "failed";
        run.observation = await this.parts.observer.observe(signal);
        break;
      }
    }
    return { ...run, result: this.parts.mask.text(said.join("\n")) };
  }

  private async line(
    args: ScriptRunArgs,
    line: ScriptLine,
    steps: number,
    signal: AbortSignal,
  ): Promise<LineResult | "denied"> {
    if (!isActing(line)) return this.lookAt(line);
    if (steps >= args.maxSteps) throw new ScriptError("the run has no steps left");
    const { goal, history, trace, taken } = args;
    const element = await findOne(this.locator(line), this.parts.lineMs, this.parts.mask);
    const step = { goal, call: line.call, element, history, trace, stepNo: taken + steps + 1 };
    const done = await this.step.run(step, signal);
    if (done === "denied") return done;
    if (done === "nothing to do") return { said: "it already was so" };
    return { ...done, said: done.progress ? "the page changed" : "nothing visible changed" };
  }

  /** The lines that change nothing. */
  private async lookAt(line: ScriptLine): Promise<LineResult> {
    const { lineMs, mask } = this.parts;
    const locator = this.locator(line);
    if (line.call.do === "wait") {
      await waitForMatch(locator, lineMs);
      return { said: "it is there" };
    }
    const element = await findOne(locator, lineMs, mask);
    switch (line.call.do) {
      case "scroll":
        await element.scrollIntoViewIfNeeded({ timeout: lineMs });
        return { said: "scrolled" };
      case "outline":
        return { said: `\n${cut(await outlineOf(locator.filter({ visible: true }), mask))}` };
      case "readText":
        return { said: cut(mask.text(await element.innerText())) };
      default: {
        const seen = InspectedElementSchema.parse(await element.evaluate(INSPECT_ELEMENT));
        if (seen.password) return { said: "(a password is not shown)" };
        const value = await element.inputValue({ timeout: lineMs }).catch(() => {
          throw new ScriptError("this is not a field with a value");
        });
        return { said: cut(JSON.stringify(mask.field(value))) };
      }
    }
  }

  private locator(line: ScriptLine) {
    return locatorOf(this.parts.page, line.at, (text) => this.step.valueOf(text));
  }
}

/** Masked before it is cut: half a value would not be recognized. */
function cut(text: string): string {
  return text.length <= MAX_READ ? text : `${text.slice(0, MAX_READ)}\n(cut, read a smaller part)`;
}
