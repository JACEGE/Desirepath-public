import type { StepCheckRequest } from "@desirepath/core";
import { describe, expect, it } from "vitest";
import { candidate } from "../../testing/fixtures.js";
import { JevClient } from "./JevClient.js";
import { JevStepChecker } from "./JevStepChecker.js";

const key = process.env["TYPESAFE_API_KEY"];
const live = Boolean(key) && process.env["DESIREPATH_LIVE"] === "1";
const signal = new AbortController().signal;

const room: StepCheckRequest = {
  task: "Book the large room for Friday; if it is taken, take the cellar.",
  page: {
    url: "http://x/rooms",
    title: "Rooms",
    text: "Which room? Small room Cellar Large room: taken on this day",
    digest: "",
    unavailable: ["Large room (radio)"],
  },
  candidates: [
    candidate("c1", "radio", "Small room", ["click"]),
    candidate("c2", "radio", "Cellar", ["click"]),
    candidate("c3", "button", "Reserve", ["click"]),
  ],
  history: [],
  steps: [
    { candidateId: "c1", kind: "click", target: "Small room" },
    { candidateId: "c2", kind: "click", target: "Cellar" },
  ],
  next: false,
};
const account: StepCheckRequest = {
  task: "Log in and send 80 EUR from my savings account to Paul.",
  page: { url: "http://x/a", title: "Bank", text: "Current account Balance 120 EUR", digest: "" },
  candidates: [
    {
      ...candidate("c1", "combobox", "Account", ["select"]),
      options: {
        chosen: { text: "Current account", value: "" },
        offered: ["Current account", "Savings account"],
        more: 0,
      },
    },
    candidate("c2", "button", "Transfer", ["click"]),
  ],
  history: [{ kind: "click", role: "button", name: "Log in", outcome: "state changed" }],
  steps: [{ candidateId: null, kind: "click", target: "Transfer" }],
  next: true,
};

describe.skipIf(!live)("JevStepChecker (live)", () => {
  it("finds a wrong pick and an action that comes too early, and reports the time", async () => {
    const checker = new JevStepChecker({ client: new JevClient({ apiKey: key ?? "" }) });
    const times: number[] = [];
    for (let i = 0; i < 6; i++) {
      const from = performance.now();
      const found = await checker.check(i % 2 ? account : room, signal);
      times.push(Math.round(performance.now() - from));
      expect(found.map((o) => [o.step.target, o.concern])).toEqual([
        i % 2 ? ["Transfer", "first"] : ["Small room", "differs"],
      ]);
    }
    process.stdout.write(`step check ms: ${times.join(" ")}\n`);
  }, 30_000);
});
