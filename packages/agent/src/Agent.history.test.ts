import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DECIDE_MARKER,
  DONE_MARKER,
  LlmDecisionModel,
  LlmGoalJudge,
  LlmTextFiller,
  RankerDecisionModel,
} from "@desirepath/decision";
import { createFakeLanguageModel } from "@desirepath/decision/testing";
import type { Ranker, RankRequest } from "@desirepath/core";
import { SqliteGraphStore } from "@desirepath/memory";
import { Agent } from "./Agent.js";
import { type Harness, startHarness } from "./testing/harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const variables = {
  name: "Ada",
  email: "ada@example.com",
  topic: "Support",
  message: "Hello there",
};

type Pick = (lines: string[]) => string | undefined;
const idOf = (line: string | undefined): string | null => line?.match(/^- (\S+)/)?.[1] ?? null;

/** Fake LLM: `pick` chooses a prompt line; the judge is done once `isDone()` says so. */
function fakeDeps(pick: Pick, isDone: () => boolean) {
  const prompts: string[] = [];
  const llm = createFakeLanguageModel((prompt) => {
    if (prompt.includes(DONE_MARKER)) return { done: isDone(), reason: "scripted" };
    if (!prompt.includes(DECIDE_MARKER)) return { variable: null, value: "x" };
    prompts.push(prompt);
    const line = pick(prompt.split("\n").filter((l) => l.startsWith("- ")));
    return { candidateId: idOf(line), confidence: 0.9, reason: "scripted" };
  });
  return {
    prompts,
    deps: {
      rungs: [{ name: "llm" as const, model: new LlmDecisionModel({ model: llm }) }],
      textFiller: new LlmTextFiller({ model: llm }),
      goalJudge: new LlmGoalJudge({ model: llm }),
    },
  };
}

async function openForm(maxSteps = 15) {
  const page = await h.newPage();
  await page.goto(`${h.server.baseUrl}/form.html`);
  const store = new SqliteGraphStore(":memory:");
  return { page, store, config: { variables, maxSteps } };
}

describe("loop guard and step history", () => {
  it("a model that always wants the first fill still moves on (guard hides done fields)", async () => {
    const { page, store, config } = await openForm();
    // Naive: first fill/select line, else Submit. Without the guard this is the saucedemo loop.
    const naive: Pick = (lines) =>
      lines.find((l) => /actions: (fill|select)\b/.test(l)) ??
      lines.find((l) => l.includes('"Submit"'));
    let submitted = false;
    const { deps } = fakeDeps(
      (lines) => {
        const line = naive(lines);
        submitted ||= line?.includes('"Submit"') === true;
        return line;
      },
      () => submitted,
    );
    const result = await new Agent(page, config, { ...deps, store }).run("send the form");
    expect(result).toMatchObject({ success: true, steps: 5 });
    expect(await page.getByRole("textbox", { name: "Name" }).inputValue()).toBe("Ada");
    expect(await page.getByRole("textbox", { name: "Email" }).inputValue()).toBe("ada@example.com");
    expect(await page.getByRole("combobox", { name: "Topic" }).inputValue()).toBe("support");
    expect(await page.getByRole("textbox", { name: "Message" }).inputValue()).toBe("Hello there");
    await page.getByText("Thanks, your message was sent.").waitFor();
    store.close();
  });

  it("shows the history and field state to the model, never a value", async () => {
    const { page, store, config } = await openForm();
    // History-aware model: fills a field only while the prompt lists it as "empty".
    let submitted = false;
    const { deps, prompts } = fakeDeps(
      (lines) => {
        const empty = lines.find((l) =>
          /actions: (fill|select)( \| (empty|has selection))?$/.test(l),
        );
        const line = empty ?? lines.find((l) => l.includes('"Submit"'));
        submitted ||= line?.includes('"Submit"') === true;
        return line;
      },
      () => submitted,
    );
    const result = await new Agent(page, config, { ...deps, store }).run("send the form");
    expect(result.success).toBe(true);
    const last = prompts.at(-1) ?? "";
    expect(last).toContain("Steps done so far");
    expect(last).toContain('1. filled textbox "Name" with %name% -> state changed');
    expect(last).not.toContain('| textbox | "Name" |'); // done fields are not offered again
    expect(last).toContain('| checkbox | "Subscribe to newsletter" | actions: click | unchecked');
    for (const secret of Object.values(variables)) expect(last).not.toContain(secret);
    store.close();
  });

  it("does not offer a step again once it had no visible effect", async () => {
    const page = await h.newPage();
    await page.goto(`${h.server.baseUrl}/login.html`);
    const store = new SqliteGraphStore(":memory:");
    // Empty submit only raises an inline alert: new text once, so one more try, then no effect.
    const { deps, prompts } = fakeDeps(
      (lines) => lines.find((l) => l.includes('"Sign in"')),
      () => false,
    );
    const result = await new Agent(page, { variables, maxSteps: 6 }, { ...deps, store }).run("x");
    expect(result).toMatchObject({ success: false, steps: 2 });
    expect(prompts).toHaveLength(3);
    expect(prompts[2]).toContain('clicked button "Sign in" -> no visible change');
    expect(prompts[2]).not.toMatch(/- c[\d-]+ \| button \| "Sign in"/);
    store.close();
  });

  it("hands the run's history to a rung-2 ranker, placeholders only", async () => {
    const { page, store, config } = await openForm();
    const seen: RankRequest[] = [];
    let submitted = false;
    const ranker: Ranker = {
      score: async (req) => {
        seen.push(req);
        const empty = req.candidates.find((c) => c.actions.includes("fill") && !c.status?.filled);
        const pick = empty ?? req.candidates.find((c) => c.name === "Submit");
        submitted ||= pick?.name === "Submit";
        return new Map(req.candidates.map((c) => [c.id, c.id === pick?.id ? 0.95 : 0]));
      },
    };
    const { deps } = fakeDeps(
      () => undefined,
      () => submitted,
    );
    const rungs = [{ name: "ranker" as const, model: new RankerDecisionModel(ranker) }];
    const result = await new Agent(page, config, { ...deps, rungs, store }).run("send the form");
    expect(result.success).toBe(true);
    expect(seen[0]?.history ?? []).toHaveLength(0);
    const last = seen.at(-1)?.history ?? [];
    expect(last.length).toBeGreaterThan(1);
    expect(JSON.stringify(last)).toContain("%name%");
    for (const secret of Object.values(variables))
      expect(JSON.stringify(last)).not.toContain(secret);
    store.close();
  });
});
