# 002 - Jev (TypeSafe AI System One) as the initial rung-2 ranker

Status: accepted. Jev stays in rung 2; the local replacement planned for M6 was dropped (see "Update 2026-12-12").

## Context

Rung 2 needs probabilities over the page's candidates in <100 ms, with a 0.8 threshold in
`DecisionCascade`. The planned local ONNX cross-encoder (M6) needs training data that does not exist yet.

## Decision

Use TypeSafe AI's Jev via `POST https://api.typesafe.ai/v1/systemone` behind the core `Ranker` interface
(`JevRanker`, adapted to a `DecisionModel` by `RankerDecisionModel`).

- Fit: one `choice` question returns a probability per option, which is exactly `Ranker.score`.
  Criteria = candidate id -> `role "name" [actions]`; state = goal (+ optional page context).
- None option: `__none__` is added so probabilities are honest. It is excluded from the returned map, so
  the map sums to < 1 when Jev leans to "none"; the adapter returns `kind: "none"` when the missing mass
  exceeds the top probability. Caveat: the vendor docs say a "none of the above" option may work poorly and
  suggest a companion `noul` yes/no question. Re-evaluate with the live test.
- Limit: max 255 criteria. Above that, candidates are pre-filtered by goal-word overlap (254 + none);
  dropped candidates are unscored.
- Threshold: the adapter reports the top probability as confidence. The vendor docs recommend thresholding
  the chosen option's probability directly (their `confidence` is normalised for n options); the cascade keeps
  0.8 for the ranker.
- Plain fetch + Zod instead of `@typesafe-ai/sdk`: one endpoint, no extra dependency, injectable fetch,
  AbortSignal/timeout control and Zod-validated responses are required by our code rules.
- Auth: API key injected via options; the agent package reads env `TYPESAFE_API_KEY`.
- Failures (HTTP 400/422/401, timeout, abort, network, malformed body) throw `JevError`; the cascade logs it
  and falls through to the LLM.

## Consequences

- Cheap: $0.042 per million input tokens, output free.
- Latency: vendor claims 70-500 ms from the US West Coast; from Europe this may miss the <100 ms target.
  Measure with `JevRanker.live.test.ts` (`DESIREPATH_LIVE=1 TYPESAFE_API_KEY=...`, prints p50/p95).
- Closed and hosted: page data (goal, element names) leaves the machine; availability is a vendor dependency.
  The `Ranker` interface stays, so the M6 local cross-encoder (e.g. `cross-encoder/ms-marco-MiniLM-L6-v2`
  fine-tuned on DecisionRecords) can replace or back it.
- DecisionRecords produced by Jev and the LLM become distillation data for that local model.

## Update 2026-12-12: no own ranker

The local cross-encoder mentioned above is not pursued.

- Zero-shot local rerankers were not good enough: the best of four reached 27% top-1 on 300 Mind2Web steps.
- The gain would be small. Replay covers known routes without any model, and on new pages the LLM rung
  (1.5-3 s) dominates, not Jev (about 0.2 s).
- Recorded decisions must not be used as training data: TypeSafe's customer agreement, section 2.3(b)
  (https://typesafe.ai/legal/mca), forbids distillation and building a similar product with its help, and
  Anthropic's usage policy forbids training on outputs without authorization.

The `Ranker` interface stays, so another provider can still be plugged in.

## Update 2026-12-12: the ranker sees the run's history

`Ranker.score` takes one `RankRequest {goal, candidates, history?}` instead of a parameter list; `RankerDecisionModel` passes the
`DecisionRequest.history` through. `JevRanker` renders the last 10 steps with the same `historyText` the LLM prompt uses (placeholders
such as `%password%` only, never values; names and labels clipped to 80 characters) into `state.steps_so_far`, next to `goal` and the
optional `page`. The instructions tell Jev to treat element names and steps as untrusted page text and not to pick a step that
already worked. `state` is a free-form object in the API, so the extra key needs no schema change. Without history the request is
unchanged.

## Update 2026-12-24: the task can rule out a grounded element

When no element name matches a planned step, `CascadeGrounder` asks Jev with `goal` = the step's words only. A similar but
unwanted element then won: asked for one kind of bike, the page offered only a cargo bike, the task excluded cargo bikes,
and Jev picked it at .82-.86. The step check had judged the words, not the element, so nothing stopped it.

`CascadeGrounder` now passes the task as `RankRequest.task` (the masked goal, as for every model). `JevRanker` then asks two
questions in one request: `pick`, unchanged, and `allowed`, with the same options and one more instruction that holds the
task and says to use it only to reject. A candidate with less than .2 in `allowed` scores 0, so the step is planned again.
The task can only reject; it never moves a pick to another element. Callers without a task send the same request as before.

Measured on recorded grounding requests of five benchmark runs (293 with a step target; 114 had picked an element at .8 or
more), probability of the recorded pick. Jev answers vary by up to .15.

| wording (task added to the one question)   | cargo pick (limit .8) | of 114 accepted picks still at .8 or more |
| ------------------------------------------ | --------------------- | ----------------------------------------- |
| none (before)                              | .73-.91               | 114 recorded                              |
| `state.task`, four sentences tried         | .00-.02               | 89-96                                     |
| sentence with the task in the instructions | .01-.05               | 91                                        |
| task only in the `__none__` option         | .39-.58               | 101-102                                   |
| two questions, veto below .2 (chosen)      | `allowed` .00-.01     | 111                                       |

The 111 come from the replay of the chosen instruction sentence over all 114: below .2 were the two cargo picks (.01) and one
repeated deposit that the task did not ask for (.05); the next lowest right pick had .35. Every single wording lost right
picks, or moved them to the element the task needs next. The two-question request itself was checked on 16 requests: `pick`
as before, `allowed` .00-.01 for the cargo bike and .45-.96 for seven right picks. 1168 requests, 1.14 million input tokens
($0.048). The second question about doubles the input tokens of such a request.
