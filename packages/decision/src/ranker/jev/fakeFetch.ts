export type SentBody = {
  model: string;
  state: unknown;
  questions: Record<
    string,
    { type: string; instructions: string; criteria: Record<string, string | null> }
  >;
};
export type Captured = { url: string; init: RequestInit; body: SentBody };

/** Test helper: a fetch that records the request and replies with a canned Response. */
export function fakeFetch(respond: () => Response | Promise<Response>) {
  const calls: Captured[] = [];
  const impl: typeof fetch = async (input, init) => {
    calls.push({
      url: String(input),
      init: init ?? {},
      body: JSON.parse(String(init?.body)) as SentBody,
    });
    return respond();
  };
  return { impl, calls };
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export function answer(probabilities: Record<string, number>) {
  const [choice] = Object.entries(probabilities).sort((a, b) => b[1] - a[1])[0] ?? [""];
  return {
    model: "jev-latest",
    answers: { pick: { type: "choice", choice, confidence: 0.9, probabilities } },
    usage: { input_tokens: 10, output_tokens: 1 },
  };
}
