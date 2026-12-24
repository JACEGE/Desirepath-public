import type {
  Candidate,
  PlanStep,
  StepCheckRequest,
  StepChecker,
  StepObjection,
} from "@desirepath/core";
import { silentLogger } from "@desirepath/decision";
import { describe, expect, it, vi } from "vitest";
import type { Observation } from "../StateObserver.js";
import { Contradictions } from "./Contradictions.js";
import { StepWatch } from "./StepWatch.js";

const element = (id: string, role: string, name: string): Candidate => ({
  id,
  role,
  name,
  actions: ["click"],
  source: "dom",
  box: { x: 0, y: 0, w: 1, h: 1 },
  locator: name,
});
const radio = element("c1", "radio", "By post");
const link = element("c2", "link", "Prices");
const stepOn = ({ id, name }: Candidate): PlanStep => ({
  candidateId: id,
  kind: "click",
  target: name,
});
const BY_POST = stepOn(radio);
const on = {
  url: "http://x/",
  state: { hash: "h" },
  candidates: [radio, link],
} as unknown as Observation;

const tea = { ...element("c3", "button", "Add"), context: "Tea, 0" };
const coffee = { ...element("c4", "button", "Add"), context: "Coffee, 0" };
const menu: Observation = { ...on, url: "http://x/menu", candidates: [tea, coffee] };

const seenOn = (candidate: Candidate, now = on) => ({ candidate, now });

function watching() {
  const open: ((found: StepObjection[]) => void)[] = [];
  const asked: string[][] = [];
  const checks: StepCheckRequest[] = [];
  const checker: StepChecker = {
    check: (request) => {
      checks.push(request);
      asked.push(request.steps.map((step) => step.target));
      return new Promise((resolve) => open.push(resolve));
    },
  };
  const logger = { ...silentLogger, info: vi.fn() };
  const watch = new StepWatch({
    checker,
    request: () => ({
      task: "Fetch it",
      page: { url: on.url, title: "", text: "", digest: "" },
      candidates: on.candidates,
      variableNames: [],
      history: [],
    }),
    contradictions: new Contradictions(),
    logger,
  });
  watch.begin([BY_POST], on, []);
  const answer = (found: StepObjection[]) => {
    for (const resolve of open.splice(0)) resolve(found);
  };
  return { watch, logger, asked, checks, open, answer };
}

describe("StepWatch", () => {
  it("lets a step nobody asked about go on while another one's answer is out", async () => {
    const { watch, logger } = watching();
    await expect(watch.allows(stepOn(link), seenOn(link), [])).resolves.toBe(true);
    expect(logger.info).not.toHaveBeenCalled();
  });

  it("holds the step that was asked about until the answer is there", async () => {
    const { watch, answer } = watching();
    const settled = vi.fn();
    const allowed = watch.allows(BY_POST, seenOn(radio), []).then((ok) => {
      settled();
      return ok;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(settled).not.toHaveBeenCalled();
    answer([{ step: BY_POST, concern: "differs" }]);
    await expect(allowed).resolves.toBe(false);
  });

  it("waits only once for an answer that does not come", async () => {
    vi.useFakeTimers();
    const { watch, logger } = watching();
    const first = watch.allows(BY_POST, seenOn(radio), []);
    await vi.advanceTimersByTimeAsync(600);
    await expect(first).resolves.toBe(true);
    await expect(watch.allows(BY_POST, seenOn(radio), [])).resolves.toBe(true);
    expect(logger.info).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("asks about the control that was found, not about the name in the plan", async () => {
    const { watch, asked, answer } = watching();
    const large = element("c7", "radio", "L (102 cm)");
    const planned: PlanStep = { candidateId: null, kind: "click", target: "Large" };
    const allowed = watch.allows(planned, seenOn(large, { ...on, candidates: [large] }), []);
    expect(asked).toEqual([["By post"], ["L (102 cm)"]]);
    answer([{ step: planned, concern: "differs" }]);
    await expect(allowed).resolves.toBe(false);
  });

  it("asks which one of several equal controls was found", () => {
    const { watch, asked } = watching();
    const planned: PlanStep = { candidateId: null, kind: "click", target: "Add" };
    void watch.allows(planned, seenOn(coffee, menu), []);
    expect(asked).toEqual([["By post"], ["Add (Coffee, 0)"]]);
  });

  it("hears of a mistake in the fifth step after four in one answer", async () => {
    const { watch, asked, answer } = watching();
    const allowed = watch.allows(BY_POST, seenOn(radio), []);
    answer([1, 2, 3, 4].map(() => ({ step: BY_POST, concern: "differs" })));
    await expect(allowed).resolves.toBe(false);
    void watch.allows(stepOn(coffee), seenOn(coffee, menu), []);
    expect(asked).toHaveLength(2);
  });
});

describe("a page the planner had not seen", () => {
  const [small, large, send] = [
    element("c5", "radio", "Small"),
    element("c6", "radio", "Large"),
    element("c7", "button", "Send"),
  ];
  const url = "http://x/sizes";
  const sizes: Observation = {
    ...on,
    url,
    candidates: [small, large, send],
    page: { url, title: "", text: "Your size: small, large", digest: "" },
  };
  const plan = [stepOn(link), stepOn(small), stepOn(large), stepOn(send)];
  const [, first, second, last] = plan as [PlanStep, PlanStep, PlanStep, PlanStep];

  function arriving() {
    const watched = watching();
    watched.watch.begin(plan, on, []);
    watched.asked.length = 0;
    watched.watch.arrive(first, sizes, []);
    return watched;
  }

  it("is asked about at once, and each step only hears what concerns itself", async () => {
    const { watch, asked, open, checks } = arriving();
    expect(asked).toEqual([["Small"], ["Large", "Send"]]);
    const wrong = checks.at(-1)?.steps[1];
    if (!wrong) throw new Error("nothing was asked");
    open.at(-1)?.([{ step: wrong, concern: "differs" }]);
    open.at(-2)?.([]);
    await expect(watch.allows(first, seenOn(small, sizes), [])).resolves.toBe(true);
    await expect(watch.allows(second, seenOn(large, sizes), [])).resolves.toBe(true);
    await expect(watch.allows(last, seenOn(send, sizes), [])).resolves.toBe(false);
  });

  it("is not asked about again when only its controls changed, except for the next step", () => {
    const { watch, asked } = arriving();
    const redrawn = { ...sizes, state: { ...sizes.state, hash: "redrawn" } };
    watch.arrive(second, redrawn, []);
    expect(asked.slice(2)).toEqual([["Large"]]);
  });

  it("is only asked about up to the button that leaves it", () => {
    const { watch, asked } = watching();
    watch.begin([stepOn(link), last, first], on, []);
    watch.arrive(last, sizes, []);
    expect(asked.slice(1)).toEqual([["Send"]]);
  });

  it("is waited for once per request when no answer comes", async () => {
    vi.useFakeTimers();
    const { watch, logger } = arriving();
    for (const [step, candidate] of [
      [first, small],
      [second, large],
      [second, large],
      [last, send],
      [last, send],
    ] as const) {
      const allowed = watch.allows(step, seenOn(candidate, sizes), []);
      await vi.advanceTimersByTimeAsync(600);
      await expect(allowed).resolves.toBe(true);
    }
    expect(logger.info).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });
});

describe("a button that leads on", () => {
  const text = "Tea 0 Add, Coffee 0 Add, choose your drinks";
  const shows = (shown: string): Observation => ({
    ...menu,
    page: { url: menu.url, title: "", text: shown, digest: shown },
  });
  const next = element("c9", "button", "Next");

  it.each([
    ["ends what was compared, even if only numbers changed", next, `${text} 2`, true],
    ["is not one of several equal ones", tea, `${text} 2`, false],
    ["is not one that did nothing", next, text, false],
  ])("%s", async (_what, pressed, after, isAskedAgain) => {
    const { watch, asked, answer } = watching();
    const before = watch.allows(stepOn(coffee), seenOn(coffee, shows(text)), []);
    answer([]);
    await before;
    const now = shows(after);
    watch.acted(stepOn(pressed), now, { candidate: pressed, from: shows(text) });
    void watch.allows(stepOn(coffee), seenOn(coffee, now), []);
    expect(asked.length > 2).toBe(isAskedAgain);
  });

  it("lets the same step be objected to again, and so does another address", async () => {
    const { watch, asked, answer } = watching();
    answer([{ step: BY_POST, concern: "differs" }]);
    await expect(watch.allows(BY_POST, seenOn(radio), [])).resolves.toBe(false);
    watch.begin([BY_POST], on, []);
    expect(asked).toHaveLength(1);
    watch.begin([BY_POST], { ...on, url: "http://x/second" }, []);
    expect(asked).toHaveLength(2);
    watch.acted(stepOn(next), shows(text), { candidate: next, from: on });
    watch.begin([BY_POST], on, []);
    expect(asked).toHaveLength(3);
  });

  const yes = element("c5", "button", "Yes");
  const size = element("c6", "combobox", "Size");
  const form = (shown: string): Observation => ({ ...shows(shown), candidates: [yes, size] });
  const press = (watch: StepWatch, now: Observation) =>
    void watch.allows(stepOn(yes), seenOn(yes, now), []);

  it("makes a page with the same controls a new one for the planner when it asks something else", () => {
    const { watch, asked } = watching();
    watch.begin([stepOn(yes), stepOn(yes)], form("First visit?"), []);
    press(watch, form("First visit?"));
    expect(asked).toHaveLength(1);
    watch.acted(stepOn(yes), form("Insurance?"), { candidate: yes, from: form("First visit?") });
    press(watch, form("Insurance?"));
    expect(asked.slice(1)).toEqual([["Yes"]]);
  });

  it("is no choice, after which the planner still knows its page", () => {
    const { watch, asked } = watching();
    watch.acted(stepOn(next), shows(text), { candidate: next, from: on });
    watch.begin([stepOn(yes)], form("Choose a size"), []);
    const chosen = form("Small");
    watch.acted(stepOn(size), chosen, { candidate: size, from: form("Choose a size") });
    press(watch, chosen);
    expect(asked).toHaveLength(1);
  });
});

describe("a checker that always objects", () => {
  it("is asked no more after its fourth answer", async () => {
    const { watch, asked, answer } = watching();
    for (const page of ["a", "b", "c", "d", "e", "f"]) {
      const now = { ...on, url: `http://x/${page}` };
      const allowed = watch.allows(BY_POST, seenOn(radio, now), []);
      answer([{ step: BY_POST, concern: "differs" }]);
      await allowed;
    }
    expect(asked).toHaveLength(5);
  });
});
