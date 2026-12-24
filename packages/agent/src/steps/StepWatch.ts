import type {
  Candidate,
  HistoryEntry,
  PlanRequest,
  PlanStep,
  StepChecker,
  StepObjection,
} from "@desirepath/core";
import { type Logger, isChoice, meantBy, stepText } from "@desirepath/decision";
import type { Observation } from "../StateObserver.js";
import { Comparisons } from "./Comparisons.js";
import type { Contradictions } from "./Contradictions.js";
import {
  type FoundStep,
  asFound,
  changesSomething,
  foundBeforeLeaving,
  leadsOn,
  repeats,
  sameStep,
  twinsOf,
} from "./plannedSteps.js";
import { onlyEchoes } from "./onlyEchoes.js";
import { isSamePlace } from "./samePlace.js";
import { type DoneStep, settles } from "./settled.js";
import { type Check, partAbout } from "./stepCheck.js";

/** The longest a step waits for the checker; what comes later is not waited for. */
const MAX_WAIT_MS = 600;
const MAX_OBJECTING_ANSWERS = 4;

export type StepWatchParts = {
  /** Without one every step is fine. */
  checker: StepChecker | undefined;
  /** What a model is shown of a page. */
  request: (observation: Observation, history: readonly HistoryEntry[]) => PlanRequest;
  /** Keeps the objections until they are settled. */
  contradictions: Contradictions;
  logger: Logger;
};

/** Not the browser's own buttons, and not waiting. */
const touchesPage = ({ kind }: PlanStep): boolean =>
  kind !== "back" && kind !== "open" && kind !== "wait";

type Question = {
  on: Observation;
  history: readonly HistoryEntry[];
  steps: readonly PlanStep[];
  next: boolean;
};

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
  private plan: readonly PlanStep[] = [];
  private plannedOn: Observation | undefined;
  /** The page the steps were compared on last, whatever the run has typed into it since. */
  private place: Observation | undefined;
  private readonly compared = new Comparisons();
  private objectingAnswers = 0;
  private hasMovedOn = false;
  private raised: { step: PlanStep; url: string }[] = [];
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
    const found = asFound(step, on.candidate);
    if (leadsOn(found, on.from, to)) this.moveOn(found, on.from);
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
    this.plan = steps;
    this.plannedOn = on;
    this.place = on;
    this.hasMovedOn = false;
    this.seen = new Set([pageKey(on)]);
    const choices = steps.filter((step) => isChoice(step, on.candidates));
    const check = this.ask({ on, history, steps: choices, next: false });
    for (const step of choices) {
      const meant = meantBy(step, on.candidates);
      if (check && meant) this.compared.note(asFound(step, meant), on, check);
    }
  }

  arrive(step: PlanStep, on: Observation, history: readonly HistoryEntry[]): void {
    if (!touchesPage(step) || this.seen.has(pageKey(on))) return;
    this.seen.add(pageKey(on));
    const [first] = foundBeforeLeaving([step], on.candidates);
    if (first && this.place && this.wasOn(this.place, first, on)) return;
    this.place = on;
    const next = this.ask({ on, history, steps: [first?.step ?? step], next: true });
    if (first && next) this.compared.note(first, on, next);
    if (first && changesSomething(first.step, first.candidate)) return;
    this.lookAhead(this.plan.slice(this.plan.indexOf(step) + 1), on, history);
  }

  /** Whether the plan may go on with this step; false = there are objections to answer first. */
  async allows(
    step: PlanStep,
    { candidate, now }: { candidate: Candidate; now: Observation },
    history: readonly HistoryEntry[],
  ): Promise<boolean> {
    const own = this.compare(asFound(step, candidate), now, history);
    if (changesSomething(step, candidate)) await this.waitForAll();
    else {
      const about = (check: Check) => check === own || check.steps.includes(step);
      await this.wait(this.checks.filter((c) => !c.found && !c.request.isLate && about(c)));
    }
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
    this.compared.clear();
  }

  private moveOn(done: FoundStep, from: Observation): void {
    this.hasMovedOn = true;
    this.raised = [];
    this.compared.keepOnly(done, from);
  }

  private lookAhead(
    steps: readonly PlanStep[],
    on: Observation,
    history: readonly HistoryEntry[],
  ): void {
    const later = foundBeforeLeaving(steps, on.candidates).filter(
      (found) => this.mustCompare(found, on) && !this.compared.stillValid(found, on, this.typed),
    );
    const check = this.send({ on, history, steps: later.map(({ step }) => step), next: false });
    if (!check) return;
    for (const found of later) this.compared.note(found, on, partAbout(check, found.step));
  }

  private get typed(): string[] {
    return this.done.flatMap(({ kind, text }) => (kind === "fill" && text ? [text] : []));
  }

  /** The control was there when `place` was looked at, and since then only typed entries came to that page. */
  private wasOn(place: Observation, { candidate }: FoundStep, now: Observation): boolean {
    return twinsOf(candidate, place).length > 0 && onlyEchoes(place, now, this.typed);
  }

  private mustCompare(found: FoundStep, on: Observation): boolean {
    const { step, candidate } = found;
    return (
      isChoice(step, on.candidates) || (changesSomething(step, candidate) && !this.knows(found, on))
    );
  }

  private knows(found: FoundStep, on: Observation): boolean {
    const { plannedOn, hasMovedOn } = this;
    if (!plannedOn) return false;
    if (pageKey(plannedOn) !== pageKey(on)) return this.wasOn(plannedOn, found, on);
    return !hasMovedOn || isSamePlace(plannedOn, on);
  }

  private compare(
    found: FoundStep,
    now: Observation,
    history: readonly HistoryEntry[],
  ): Check | undefined {
    const known = this.compared.stillValid(found, now, this.typed);
    if (known) {
      if (!known.request.isLate && !this.checks.includes(known)) this.checks.push(known);
      return known;
    }
    if (!this.mustCompare(found, now)) return undefined;
    const check = this.ask({ on: now, history, steps: [found.step], next: false });
    if (check) this.compared.note(found, now, check);
    return check;
  }

  private ask(question: Question): Check | undefined {
    const check = this.send(question);
    if (check) this.checks.push(check);
    return check;
  }

  private send({ on, history: done, steps: wanted, next }: Question): Check | undefined {
    const { checker, request, logger } = this.parts;
    const wasRaised = (step: PlanStep) =>
      this.raised.some((r) => r.url === on.url && sameStep(r.step, step));
    const steps = wanted.filter((step) => !wasRaised(step));
    if (!checker || steps.length === 0) return undefined;
    if (this.objectingAnswers >= MAX_OBJECTING_ANSWERS) return undefined;
    const { task, page, candidates, history } = request(on, done);
    const { missing } = this;
    const asked = { task, page, candidates, history, steps, next, missing };
    const { signal } = this.stop;
    const check: Check = { on, steps, answer: Promise.resolve(), request: { isLate: false } };
    check.answer = checker.check(asked, signal).then(
      (found) => {
        check.found = found;
      },
      (error: unknown) => {
        check.found = [];
        if (!signal.aborted) logger.warn("step check failed", { error: String(error) });
      },
    );
    return check;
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
    for (const check of waiting) check.request.isLate = !check.found;
    const ms = Math.round(performance.now() - from);
    this.parts.logger.info?.("waited for the step check", { ms });
  }

  private collect(): boolean {
    const found = this.checks.flatMap((check) => check.found ?? []);
    for (const { on, found: raised = [] } of this.checks) {
      for (const o of raised) if (isChoice(o.step, on.candidates)) this.choices.add(o);
      this.raised.push(...raised.map(({ step }) => ({ step, url: on.url })));
    }
    this.checks = this.checks.filter((check) => !check.found);
    if (found.length === 0) return false;
    this.objectingAnswers += 1;
    this.drop();
    this.parts.contradictions.raise(found);
    const what = found.map((o) => `${stepText(o.step)}: ${o.concern}`).join("; ");
    this.parts.logger.warn("planned steps seem wrong", { what });
    return true;
  }
}
