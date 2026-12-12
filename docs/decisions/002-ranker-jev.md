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
