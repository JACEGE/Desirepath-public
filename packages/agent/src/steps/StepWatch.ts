import type {
  Candidate,
  HistoryEntry,
  PlanRequest,
  PlanStep,
  StepChecker,
  StepObjection,
} from "@desirepath/core";
import { type Logger, isChoice, stepText } from "@desirepath/decision";
import type { Observation } from "../StateObserver.js";
import type { Contradictions } from "./Contradictions.js";
import { changesSomething, repeats, sameStep } from "./plannedSteps.js";
import { type DoneStep, settles } from "./settled.js";

/** The longest a step waits for the checker; what comes later is not waited for. */
const MAX_WAIT_MS = 600;
/** Objections raised in one attempt at most. */
const MAX_OBJECTIONS = 4;

export type StepWatchParts = {
  /** Without one every step is fine. */
  checker: StepChecker | undefined;
  /** What a model is shown of a page. */
  request: (observation: Observation, history: readonly HistoryEntry[]) => PlanRequest;
  /** Keeps the objections until they are settled. */
  contradictions: Contradictions;
  logger: Logger;
};

type Check = {
  on: Observation;
  steps: readonly PlanStep[];
  answer: Promise<void>;
  found?: readonly StepObjection[];
  late?: boolean;
};

/** Not the browser's own buttons, and not waiting. */
const touchesPage = ({ kind }: PlanStep): boolean =>
  kind !== "back" && kind !== "open" && kind !== "wait";

const pageKey = (on: Observation): string => `${on.url}|${on.state.hash}`;

/**
 * Has the steps of a plan compared with the task while the plan is already carried out. A step waits
 * for the answer about itself, one that changes something for all answers. The planner hears of an objection until it is settled:
 * the step was undone or replaced, or planned again after thinking about it. No step is objected to twice.
 */
export class StepWatch {
  missing: readonly string[] = [];
  private checks: Check[] = [];
  private stop = new AbortController();
  /** Pages the planner saw or a check was made on. */
  private seen = new Set<string>();
  private readonly raised: PlanStep[] = [];
  private readonly done: PlanStep[] = [];
  /** Objections to picking one of several things. */
  private readonly choices = new Set<StepObjection>();
  private insisted = false;

  constructor(private readonly parts: StepWatchParts) {}

  /** What the next plan has to answer. */
  get objections(): readonly StepObjection[] {
    return this.parts.contradictions.steps;
  }

  /** The new plan keeps a step that was objected to: true = the planner should think about it once. */
  insists(steps: readonly PlanStep[]): boolean {
    const { contradictions } = this.parts;
    const kept = contradictions.steps.filter((o) => repeats(steps, o));
    const again = !this.insisted && kept.length > 0;
    if (this.insisted) contradictions.steps = this.objections.filter((o) => !kept.includes(o));
    this.insisted = again;
    return again;
  }

  /** A step was done: it may undo or replace what was objected to. */
  acted(
    step: PlanStep,
    to: Observation,
    on: Pick<DoneStep, "candidate" | "from"> | undefined,
  ): void {
    if (!on) return;
    const { contradictions } = this.parts;
    this.done.push(step);
    contradictions.steps = this.objections.filter((o) => {
      const wasDone = this.done.some((other) => sameStep(other, o.step));
      return !settles(o, wasDone || this.choices.has(o), { step, to, ...on });
    });
  }

  /** A fresh plan: what it chooses on the page it was made for. */
  begin(steps: readonly PlanStep[], on: Observation, history: readonly HistoryEntry[]): void {
    this.drop();
    this.seen = new Set([pageKey(on)]);
    const choices = steps.filter((step) => isChoice(step, on.candidates));
    this.ask({ on, history, steps: choices, next: false });
  }

  /** The next step, on a page the planner had not seen when it planned it. */
  arrive(step: PlanStep, on: Observation, history: readonly HistoryEntry[]): void {
    if (!touchesPage(step) || this.seen.has(pageKey(on))) return;
    this.seen.add(pageKey(on));
    this.ask({ on, history, steps: [step], next: true });
  }

  /** Whether the plan may go on with this step; false = there are objections to answer first. */
  async allows(step: PlanStep, candidate: Candidate): Promise<boolean> {
    if (changesSomething(step, candidate)) await this.waitForAll();
    else await this.wait(this.checks.filter((c) => !c.found && !c.late && c.steps.includes(step)));
    return !this.collect();
  }

  /** The plan is used up: hears the last answers about it. True = there are new objections. */
  async passed(): Promise<boolean> {
    await this.waitForAll();
    return this.collect();
  }

  /** Forgets what was asked about a plan that is not followed any more. */
  drop(): void {
    this.stop.abort();
    this.stop = new AbortController();
    this.checks = [];
  }

  private ask(args: {
    on: Observation;
    history: readonly HistoryEntry[];
    steps: readonly PlanStep[];
    next: boolean;
  }): void {
    const { checker, request, logger } = this.parts;
    const steps = args.steps.filter((step) => !this.raised.some((r) => sameStep(r, step)));
    if (!checker || steps.length === 0 || this.raised.length >= MAX_OBJECTIONS) return;
    const { task, page, candidates, history } = request(args.on, args.history);
    const { missing } = this;
    const asked = { task, page, candidates, history, steps, next: args.next, missing };
    const { signal } = this.stop;
    const check: Check = { on: args.on, steps, answer: Promise.resolve() };
    check.answer = checker.check(asked, signal).then(
      (found) => {
        check.found = found;
      },
      (error: unknown) => {
        check.found = [];
        if (!signal.aborted) logger.warn("step check failed", { error: String(error) });
      },
    );
    this.checks.push(check);
  }

  private async waitForAll(): Promise<void> {
    await this.wait(this.checks.filter((check) => !check.found));
    this.checks = this.checks.filter((check) => check.found);
  }

  private async wait(waiting: readonly Check[]): Promise<void> {
    if (waiting.length === 0) return;
    const from = performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, MAX_WAIT_MS);
    });
    await Promise.race([Promise.all(waiting.map((check) => check.answer)), late]);
    clearTimeout(timer);
    for (const check of waiting) check.late = !check.found;
    const ms = Math.round(performance.now() - from);
    this.parts.logger.info?.("waited for the step check", { ms });
  }

  private collect(): boolean {
    const found = this.checks.flatMap((check) => check.found ?? []);
    for (const { on, found: raised = [] } of this.checks) {
      for (const o of raised) if (isChoice(o.step, on.candidates)) this.choices.add(o);
    }
    this.checks = this.checks.filter((check) => !check.found);
    if (found.length === 0) return false;
    this.drop();
    this.parts.contradictions.raise(found);
    this.raised.push(...found.map((o) => o.step));
    const what = found.map((o) => `${stepText(o.step)}: ${o.concern}`).join("; ");
    this.parts.logger.warn("planned steps seem wrong", { what });
    return true;
  }
}
