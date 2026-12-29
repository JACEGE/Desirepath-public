import type {
  DecisionModel,
  Goal,
  PartChecker,
  PlanResult,
  Planner,
  PlanStep,
  Scripter,
  ScriptLine,
  StepChecker,
  StepGrounder,
} from "@desirepath/core";
import type {
  DecisionRecorder,
  GoalJudge,
  Logger,
  PlaceholderTextFiller,
  Rung,
} from "@desirepath/decision";
import type { AgentDeps } from "../AgentDeps.js";
import { ValueMask } from "../script/ValueMask.js";
import { maskDeep } from "./maskDeep.js";

type Variables = Readonly<Record<string, string>>;

/** How logs, results, the graph and most requests show a value: as the history does. */
export const placeholderMask = (variables: Variables): ValueMask =>
  new ValueMask(variables, (name) => `%${name}%`);

/**
 * An address stays as written: a page must not be able to have a value sent somewhere. What to wait for
 * is compared with the masked page.
 */
function realStep(mask: ValueMask, step: PlanStep): PlanStep {
  if (step.kind === "open" || step.kind === "wait") return step;
  const { text } = step;
  const target = mask.reveal(step.target);
  const variable = text === undefined ? undefined : mask.named(text);
  if (variable !== undefined) return { ...step, target, variable, text: undefined };
  return { ...step, target, ...(text === undefined ? {} : { text: mask.reveal(text) }) };
}

function privatePlanner(mask: ValueMask, inner: Planner): Planner {
  const real = (plan: PlanResult): PlanResult => ({
    ...plan,
    steps: plan.steps.map((step) => realStep(mask, step)),
  });
  const ahead = inner.ahead?.bind(inner);
  return {
    plan: async (req, signal) => real(await inner.plan(maskDeep(mask, req), signal)),
    ...(ahead && {
      ahead: (req, signal) => {
        const asked = ahead(maskDeep(mask, req), signal);
        return (later) => asked(maskDeep(mask, later))?.then(real);
      },
    }),
  };
}

const privateGrounder = (mask: ValueMask, inner: StepGrounder): StepGrounder => ({
  ground: (req, signal) => inner.ground(maskDeep(mask, req), signal),
});

const privatePartChecker = (mask: ValueMask, inner: PartChecker): PartChecker => ({
  check: (req, signal) => inner.check(maskDeep(mask, req), signal),
});

/** Answers with the steps it was given: by their place, since they went out masked. */
const privateStepChecker = (mask: ValueMask, inner: StepChecker): StepChecker => ({
  check: async (req, signal) => {
    const masked = maskDeep(mask, req);
    const found = await inner.check(masked, signal);
    return found.flatMap(({ step, concern }) => {
      const real = req.steps[masked.steps.indexOf(step)];
      return real ? [{ step: real, concern }] : [];
    });
  },
});

/** Selectors stay as written: they never hold what the page was shown to say. */
function realLine(mask: ValueMask, line: ScriptLine): ScriptLine {
  const real = <T extends object>(value: T): T =>
    "text" in value && typeof value.text === "string"
      ? { ...value, text: mask.reveal(value.text) }
      : value;
  return {
    ...line,
    at: line.at.map((part) => {
      if ("value" in part) return { ...part, value: real(part.value) };
      return "name" in part && part.name ? { ...part, name: real(part.name) } : part;
    }),
    call: "value" in line.call ? { ...line.call, value: real(line.call.value) } : line.call,
  };
}

/** The script language writes a variable as `$name`, so that is what it is shown. */
function privateScripter(variables: Variables, inner: Scripter): Scripter {
  const mask = new ValueMask(variables);
  return {
    write: async (req, signal) => {
      const answer = await inner.write(maskDeep(mask, req), signal);
      if (answer.kind !== "script") return answer;
      return { ...answer, lines: answer.lines.map((line) => realLine(mask, line)) };
    },
  };
}

const privateModel = (mask: ValueMask, inner: DecisionModel): DecisionModel => ({
  decide: async (req, signal) => {
    const result = await inner.decide(maskDeep(mask, req), signal);
    if (result.kind === "none" || !result.candidate) return result;
    const own = req.candidates.find((c) => c.id === result.candidateId);
    return { ...result, candidate: { ...result.candidate, ...own } };
  },
});

const privateRungs = (mask: ValueMask, rungs: readonly Rung[]): Rung[] =>
  rungs.map((rung) => ({ ...rung, model: privateModel(mask, rung.model) }));

/**
 * The filler does not even get the values, only what stands for them. The field's own name shows no
 * variable's name either: "Password for %email%" would look like the field for the email.
 */
function privateFiller(
  variables: Variables,
  mask: ValueMask,
  inner: PlaceholderTextFiller,
): PlaceholderTextFiller {
  const blank = new ValueMask(variables, () => "...");
  const named = Object.fromEntries(Object.keys(variables).map((name) => [name, `%${name}%`]));
  return {
    resolve: async ({ field, goal }, signal) => {
      const args = {
        field: maskDeep(blank, field),
        goal: maskDeep<Goal>(mask, goal),
        variables: named,
      };
      const fill = await inner.resolve(args, signal);
      const whole = variables[mask.named(fill.value) ?? ""];
      return { ...fill, value: whole ?? mask.reveal(fill.value) };
    },
  };
}

const privateJudge = (mask: ValueMask, inner: GoalJudge): GoalJudge => ({
  judge: (req, signal) => inner.judge(maskDeep(mask, req), signal),
});

const privateRecorder = (mask: ValueMask, inner: DecisionRecorder): DecisionRecorder => ({
  record: (record) => inner.record(maskDeep(mask, record)),
});

export function privateLogger(mask: ValueMask, inner: Logger): Logger {
  const { info } = inner;
  return {
    warn: (message, data) => inner.warn(mask.text(message), maskDeep(mask, data)),
    ...(info && {
      info: (message, data) => info.call(inner, mask.text(message), maskDeep(mask, data)),
    }),
  };
}

const maybe = <T, R>(value: T | undefined, wrap: (value: T) => R): R | undefined =>
  value === undefined ? undefined : wrap(value);

/**
 * Everything an agent was given, so wrapped that no request, record or log line can hold a variable's
 * value. Inside the agent the real page texts are used; answers come back with the real names.
 * A new dependency does not compile until it is listed here.
 */
export function privateDeps(deps: AgentDeps, variables: Variables): AgentDeps {
  const mask = placeholderMask(variables);
  deps.vision?.protect(mask);
  if (mask.empty) return deps;
  return {
    planner: maybe(deps.planner, (d) => privatePlanner(mask, d)),
    grounder: maybe(deps.grounder, (d) => privateGrounder(mask, d)),
    partChecker: maybe(deps.partChecker, (d) => privatePartChecker(mask, d)),
    stepChecker: maybe(deps.stepChecker, (d) => privateStepChecker(mask, d)),
    scripter: maybe(deps.scripter, (d) => privateScripter(variables, d)),
    rungs: privateRungs(mask, deps.rungs),
    recoveryRungs: maybe(deps.recoveryRungs, (d) => privateRungs(mask, d)),
    textFiller: privateFiller(variables, mask, deps.textFiller),
    goalJudge: maybe(deps.goalJudge, (d) => privateJudge(mask, d)),
    // Gets the goal from the agent, masked already.
    goalNormalizer: deps.goalNormalizer,
    decisionRecorder: maybe(deps.decisionRecorder, (d) => privateRecorder(mask, d)),
    logger: maybe(deps.logger, (d) => privateLogger(mask, d)),
    // Its pictures are covered by the session itself; the detector and the OCR are local.
    vision: deps.vision,
    // The agent wraps it in a PrivateStore.
    store: deps.store,
    // The caller's own code, on the caller's machine.
    isDone: deps.isDone,
    confirm: deps.confirm,
    perceiver: deps.perceiver,
  } satisfies Record<keyof AgentDeps, unknown>;
}
