import type { Candidate, PlanStep, StepChecker, StepObjection } from "@desirepath/core";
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

function watching() {
  let answer: (found: StepObjection[]) => void = () => undefined;
  const checker: StepChecker = { check: () => new Promise((resolve) => (answer = resolve)) };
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
  return { watch, logger, answer: (found: StepObjection[]) => answer(found) };
}

describe("StepWatch", () => {
  it("lets a step nobody asked about go on while another one's answer is out", async () => {
    const { watch, logger } = watching();
    await expect(watch.allows(stepOn(link), link)).resolves.toBe(true);
    expect(logger.info).not.toHaveBeenCalled();
  });

  it("holds the step that was asked about until the answer is there", async () => {
    const { watch, answer } = watching();
    const settled = vi.fn();
    const allowed = watch.allows(BY_POST, radio).then((ok) => {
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
    const first = watch.allows(BY_POST, radio);
    await vi.advanceTimersByTimeAsync(600);
    await expect(first).resolves.toBe(true);
    await expect(watch.allows(BY_POST, radio)).resolves.toBe(true);
    expect(logger.info).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
