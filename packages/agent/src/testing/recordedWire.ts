import { z } from "zod";
import {
  DECIDE_MARKER,
  DONE_MARKER,
  FILL_MARKER,
  PLAN_MARKER,
  SCRIPT_MARKER,
  VISION_MARKER,
} from "@desirepath/decision";

const MARKERS = {
  plan: PLAN_MARKER,
  decide: DECIDE_MARKER,
  done: DONE_MARKER,
  fill: FILL_MARKER,
  vision: VISION_MARKER,
  script: SCRIPT_MARKER,
} as const;
export type Kind = keyof typeof MARKERS | "rank" | "check" | "parts";

/** What left the machine: the whole body without its pictures, and the pictures (base64 PNG). */
export type Sent = { kind: Kind; text: string; pictures: string[] };

/**
 * One answer per kind: the text of the model, an object for a structured answer, a candidate id, or
 * words of what proves every part of the task.
 */
export type Answers = Record<Kind, (text: string, call: number) => unknown>;

const PICTURE = /"data":"([A-Za-z0-9+/=]{200,})"/g;
const QuestionSchema = z.object({ criteria: z.record(z.string(), z.string()) });
const BodySchema = z.object({
  tools: z.array(z.object({ name: z.string() })).optional(),
  questions: z.record(z.string(), QuestionSchema).optional(),
});

const reply = (body: unknown): Response =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

function claudeReply(answer: unknown, tool: string | undefined): Response {
  const text = typeof answer === "string" ? answer : JSON.stringify(answer);
  const structured = tool !== undefined && typeof answer !== "string";
  return reply({
    id: "msg",
    type: "message",
    role: "assistant",
    model: "claude",
    content: [
      structured
        ? { type: "tool_use", id: "t", name: tool, input: answer }
        : { type: "text", text },
    ],
    stop_reason: structured ? "tool_use" : "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  });
}

const jevKind = ({ questions }: z.infer<typeof BodySchema>): Kind | undefined =>
  questions && (questions["pick"] ? "rank" : questions["s0"] ? "check" : "parts");

function jevReply(
  questions: Record<string, z.infer<typeof QuestionSchema>>,
  kind: Kind,
  answer: string,
): Response {
  const [words, none] = kind === "rank" ? [`"${answer}"`, "__none__"] : [answer, "none"];
  const answers = Object.entries(questions).map(([key, { criteria }]) => {
    const said = Object.entries(criteria).find(([, says]) => says.includes(words))?.[0] ?? none;
    const choice = kind === "check" ? answer : said;
    const probabilities = { [choice]: 0.95 };
    return [key, { type: "choice", choice, confidence: 0.95, probabilities }];
  });
  const usage = { input_tokens: 1, output_tokens: 1 };
  return reply({ model: "jev", answers: Object.fromEntries(answers), usage });
}

/**
 * The network as the real clients of all models use it: records every request and answers it from a
 * script. A request nobody foresaw is an error, so a new kind has to be looked at here.
 */
export function recordedWire(answers: Answers, onSent: (sent: Sent) => Promise<void>) {
  const sent: Sent[] = [];
  const calls = new Map<Kind, number>();
  const fake: typeof fetch = async (_url, init) => {
    const raw = String(init?.body);
    const body = BodySchema.parse(JSON.parse(raw));
    const marked = Object.entries(MARKERS).filter(([, marker]) => raw.includes(marker));
    const kind = jevKind(body) ?? (marked[0]?.[0] as Kind | undefined);
    if (!kind || marked.length > 1) throw new Error("a request of an unknown kind");
    const pictures = [...raw.matchAll(PICTURE)].map((m) => m[1] ?? "");
    const record = { kind, text: raw.replace(PICTURE, '"data":""'), pictures };
    sent.push(record);
    await onSent(record);
    const call = calls.get(kind) ?? 0;
    calls.set(kind, call + 1);
    const answer = answers[kind](record.text, call);
    if (body.questions) return jevReply(body.questions, kind, String(answer));
    return claudeReply(answer, body.tools?.[0]?.name);
  };
  return { fetch: fake, sent };
}
