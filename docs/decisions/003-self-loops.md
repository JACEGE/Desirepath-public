# 003 - Self-loops, shortcuts, settling and run metrics (M5)

Status: accepted (2026-12-11).

## 1. Fills and other self-loops belong to the route, planned in memory

Superseded by 011 (2026-12-23): the recorded steps are stored per goal, so nothing is attached any more. The
paragraphs on content changes and literals still hold.

**Problem.** The fingerprint ignores field values (and digits), so fill/select/toggle and e.g. "Add to cart"
(`Cart (0)` -> `Cart (1)`) are self-loops. Dijkstra never contains a self-loop, so a planned route skipped them.
M4 patched this in `agent/routeFills.ts`.

**Options.** (a) store fills as part of the leaving edge ("compound step"): needs a schema change, a new action kind
and a merge story; (b) attach the self-loops when the route is built.

**Decision: (b), in memory.** `RoutePlanner.plan(from, goal)` calls `attachSelfLoops` (`routing/selfLoops.ts`) on the
cheapest route: for every visited state it puts the side-effect self-loops recorded for that goal in front of the
step that leaves the state, in the order they were learned (`NavigationGraph.outgoing` keeps insertion order, SQLite
orders by rowid, upserts keep the rowid). Their cost is added to `expectedCostMs`. `planTo` stays the bare shortest path.
The agent-side workaround is deleted; `Replayer` just follows `plan()`.

Content changes (2026-12-23): a step that keeps the fingerprint but changes the visible text
(`PageEvidence.digest`, e.g. a table sort) is stored with `sideEffect`. The self-loops of the goal state itself are
appended to the route, and replay reports success only after they ran. The digest is never compared during replay.

Literals (2026-12-23): text quoted from the goal is stored as `action.literal` and is part of `actionKey`, so each
item is its own fill edge. The Enter (or in-state "Add" click) that follows gets the same literal
(`agent/src/keyedByFill.ts`), otherwise all items would share one edge and lose their order. No schema change.

Rules: only `sideEffect` self-loops (a pure no-op click loop is never replayed); not before a `goto`/`back` step (the
page is left anyway); goal match is `normalizeGoalText(edge.goal) === normalizeGoalText(goal)`.
`NavigationGraph`/`SqliteGraphStore` also key goal targets by the normalized goal, so any casing/spacing resolves
to the same target. (The agent already runs the `RuleBasedGoalNormalizer` before everything else.)

Trade-off: self-loops are not scoped to a recorded run, so a side-effect self-loop learned by a wandering run of the
same goal is attached too. Loop erasure keeps side-effect loops by design, so this is the conservative choice (never
drop a state change the goal may need). A future refinement can store the loop-erased route per goal.

Replay also resolves a stored target by role + fingerprint-normalized name when the exact name changed only in digits
(`Cart (0)` vs `Cart (1)`), if that is unambiguous.

## 2. goto shortcuts

- `StateObserver` logs the first stable URL (`isStableUrl`) per observed state (`StateUrlLog`). After each run
  (`finishRun`) these are persisted in the new SQLite table `state_urls` (first sighting wins). When a repeat looks for its
  way, `shortcutsIn` gives the `goto` edges from the page it is on to every stable-URL state of the same origin. Only the
  one that is taken is stored, with what came of it.
- **None leaves a page the graph does not know.** "Archive the newest message" on an inbox that changed must not jump to the
  message of the last time. With shortcuts from there one more shop test would have been solved; the planner does it instead.
- **Hash-only URLs count as stable** (`#/orders`): on an SPA the hash is the route and a goto is a same-document
  navigation. Hashes with volatile `key=value` params (token, ...) stay unstable.
- **Ambiguous URLs are dropped** (`dropAmbiguousUrls`): a URL seen for more than one state (login form and the
  dashboard that replaces it on the same page) does not identify a state, so no shortcut targets it.
- A shortcut is only a candidate edge: its prior is `gotoDurationMs` 1500 ms and `successRate` 0.9 (config
  `shortcuts`, can be disabled). The planner takes it only when cheaper than the clicks; after the first replay the
  measured duration and success rate take over, and a goto that lands in the wrong state is a normal deviation
  (failure counted, re-plan). With the default prior, short click routes win; the browser test lowers the prior to show
  a 3-click route replaced by one goto.
- Scale (2026-12-29): until then an edge was stored from every state to every address. 30 goals on one site gave 8,280
  edges and 0.23 s of loading and saving in every run, 60 goals 32,760 edges and 0.8 s. Now it is 0.01 s for either. Unused edges of
  older files are deleted when the file is opened.

## 3. Adaptive settle

The fixed 150 ms DOM-quiet wait dominated replay latency. `waitForSettle` now waits for the load event, then for all
in-flight non-GET requests (`NetworkWatch`; GET traffic is ignored on purpose, polling would never be idle), then for
`quietMs` (default 50 ms) without DOM mutations, capped by `maxQuietMs` (1500). Config: `settle.quietMs`,
`settle.maxQuietMs`. Measured on the fixtures (median of 5 replays, per step): login 202 -> 100 ms, spa-tabs
197 -> 98 ms (`Agent.settle.test.ts`).

Client-side routes (2026-12-23): when an action changed the URL or started script/fetch/xhr/document requests
and the text has not changed, settle also waits for the first text change or for those loads, capped at 1.5 s
(`agent/src/routeSettle.ts`). Requests started later only count when they are scripts, so polling is not waited for.

## 4. decidedBy and run metrics

`edge.decidedBy` stays "how the edge was first learned" (llm/ranker/vision); it is what training/benchmark data about
the graph wants. What a run reports is per run: `RunResult.transitions[i].decidedBy` is the rung that decided that step
IN THIS RUN ("graph" for replayed steps, including a replayed edge stored as "llm"). `RunResult.metrics`:
`steps`, `replayedSteps` (= `byRung.graph`), `byRung`, `llmCalls`, `durationMs`, `stepMs[]` (per-step wall time),
`recordedSteps`/`recordedDurationMs` (what the last model-driven successful run of the goal needed, raw, before loop
erasure; stored in `goal_runs`), `savedSteps`/`savedMs` (difference, never negative, successful runs only).
Benchmark "steps without an LLM" = `byRung.graph / steps`.

## 5. Real providers

`createDefaultDeps({ env })` (`agent/src/providers`) reads `ANTHROPIC_API_KEY` (required) and `TYPESAFE_API_KEY`
(optional). Cascade after the graph pre-phase: Jev ranker (only with a TypeSafe key) -> Anthropic LLM; the text filler
uses Anthropic too. Default model `claude-haiku-5-5`, overridable per role via `models` or
`DESIREPATH_MODEL[_DECISION|_TEXT_FILL]`. `loadEnvFile()` uses node's `process.loadEnvFile` (no dotenv).
`@ai-sdk/anthropic` is the only new dependency (agent only; `check-deps` allows it there): it is the AI SDK's
official Anthropic provider and `decision` already depends on `ai`. Keys are never logged or put in error messages.
Live runs: `pnpm live` (see the demo test), skipped unless `DESIREPATH_LIVE=1` and the keys exist.
