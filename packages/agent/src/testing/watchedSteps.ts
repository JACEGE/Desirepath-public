import type {
  Candidate,
  PlanStep,
  StepCheckRequest,
  StepChecker,
  StepObjection,
} from "@desirepath/core";
import { silentLogger } from "@desirepath/decision";
import type { Observation } from "../StateObserver.js";
import { Contradictions } from "../steps/Contradictions.js";
import { StepWatch } from "../steps/StepWatch.js";

export const element = (id: string, role: string, name: string): Candidate => ({
  id,
  role,
  name,
  actions: ["click"],
  source: "dom",
  box: { x: 0, y: 0, w: 1, h: 1 },
  locator: name,
});
export const radio = element("c1", "radio", "By post");
export const link = element("c2", "link", "Prices");
export const stepOn = ({ id, name }: Candidate): PlanStep => ({
  candidateId: id,
  kind: "click",
  target: name,
});
export const BY_POST = stepOn(radio);
export const on = {
  url: "http://x/",
  state: { hash: "h" },
  candidates: [radio, link],
} as unknown as Observation;

export const tea = { ...element("c3", "button", "Add"), context: "Tea, 0" };
export const coffee = { ...element("c4", "button", "Add"), context: "Coffee, 0" };
export const menu: Observation = { ...on, url: "http://x/menu", candidates: [tea, coffee] };

export const seenOn = (candidate: Candidate, now = on) => ({ candidate, now });

type Watched = {
  watch: StepWatch;
  /** What was logged as worth knowing. */
  noted: string[];
  asked: string[][];
  checks: StepCheckRequest[];
  open: ((found: StepObjection[]) => void)[];
  answer: (found: StepObjection[]) => void;
};

export function watching(): Watched {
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
  const noted: string[] = [];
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
    logger: { ...silentLogger, info: (message: string) => void noted.push(message) },
  });
  watch.begin([BY_POST], on, []);
  const answer = (found: StepObjection[]) => {
    for (const resolve of open.splice(0)) resolve(found);
  };
  return { watch, noted, asked, checks, open, answer };
}
