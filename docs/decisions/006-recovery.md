# 006 - Recovery: back to a known good point and retry

Status: accepted (2026-12-12).

## Problem

A run ended with failure when the cascade loop got stuck ("no decision", "no progress: 3 steps in a row had no visible
effect", "no actionable candidates left", "max steps reached"). Replay already re-plans on deviation, but nothing took
the page back to a point from which a different choice could work.

## Design

`RunOrchestrator` runs replay, then the loop (attempt 0). While the loop's outcome is `stuck` it asks the
`RecoveryPolicy`; on `retry` it runs a fresh `StepLoop` (attempt n, own `TraceRecorder`) from the returned start.

- **stuck** = `LoopOutcome.stuck`: no success and no denied irreversible action (a denial makes the user's "no" final;
  replay "denied" never reaches the loop). A whole-run abort/timeout throws `OperationAbortedError` and never reaches
  recovery; the orchestrator also checks `signal.aborted` before every retry.
- **Targets** (`recoveryTargets.ts`, pure): the states of this run's trail (replay + loop transitions of all attempts),
  latest first, ending with the entry state. A state qualifies when it has a stable URL (`StateUrlLog.urlOf`, ambiguous
  URLs dropped), or a planned route to a goal target (`RoutePlanner.plan`), or is the entry state (goto the start URL
  captured at run start). Never a target: the state the loop is stuck in, and stuck states of earlier attempts.
- **Navigation** (`RecoveryNavigator`): goto the URL via `StepActor` (settle + side-effect monitoring), else follow
  `RoutePlanner.planTo(current, target)` with the `EdgeRunner`, refusing routes that contain an irreversible edge. The
  result is observed and must have the target's fingerprint, otherwise the next target is tried. No target reachable ->
  skip.
- **Retry**: `LoopStart` gets `blocked` (the no-effect/failed candidates of all attempts, one shared set), `avoid`
  (state + locator of the step that left the recovery point toward the dead end, so the same choice is not offered at
  that state again), and `maxSteps` (what is left of `config.maxSteps`, loop steps only, shared by all attempts).
  `RunHistory` starts fresh (the model sees only what the retry did).
- **Escalation**: `AgentDeps.recoveryRungs` replace `rungs` on retries (`config.recovery.escalate`, default true; when
  the deps have none the same rungs are used). It is a deps field, not a config value, because config is plain
  serializable data and a rung list holds model objects. `createDefaultDeps` fills it from `DESIREPATH_MODEL_RECOVERY`
  (same ranker/llm/vision rungs, that model id for llm and vision); unset = none. `DESIREPATH_MODEL` does not set it.
- **Bounds**: `recovery: { enabled: true, maxAttempts: 2, escalate: true }`. Retries stop at maxAttempts, when no loop
  steps are left in the budget, or at the run timeout. `enabled: false` or `maxAttempts: 0` builds no policy: old
  behavior exactly. Each attempt is counted when navigation succeeded. The same target may be used again (e.g. the entry)
  because `avoid` has grown by then; a retry that makes no step ends stuck in its target, which is never a target, so the
  chain terminates.
- **Result**: `RunResult.recoveries` (also `RunOutcome.recoveries`); the reason gets ` (after N recovery attempt[s])`, or
  `; recovery skipped: <why>` when the policy refused. `formatRow` prints `recoveries=N`. Navigation gotos are not
  counted in `steps`/`stepMs`; `transitions` contains the steps of every attempt in order.

## Side effects

`irreversibleStep(t)`: the monitor flagged the step (POST/cookie/storage) and it is not a fill/select/checkbox-radio-switch
toggle (those are flagged `sideEffect` only so loop erasure keeps them; they are re-doable). Rule: **only states after the
last irreversible step of the trail are targets.** Going back before it would make the retry likely to repeat it (a second
login, a second order), so when no later target exists recovery is skipped and the run fails with
`recovery skipped: a step with side effects (click "Sign in") lies between every known good state and here, so it cannot
be redone`. The check uses the cumulative trail of all attempts (conservative: steps of an earlier dead end that
had side effects also count). Chosen over "retry anyway" because a wrong second POST costs more than a failed run.

## Learning

At a successful navigation the dead end's edges (the step that left the recovery point, plus the no-progress self-loops
after it) get `store.recordOutcome(key, ok:false)`, so the planner's success rate for them drops. Every edge, including
the retry's, is upserted by `TraceRecorder` as before; on success the retry loop marks its route to the goal. State URLs
and goto shortcuts are persisted by `finishRun` as usual, which connects entry -> goal for later runs.

## Known gaps

- The retry's route is recorded from the recovery point only (the entry -> point part comes from derived shortcuts).
- `avoid` is per state and locator; a page that renders the same element differently (new locator) is offered again.
- Recovery to a state without URL needs a known route in the stored graph; first-time goals mostly get entry/URL targets.
- Recovery by goto does not undo client-side state (cart in memory); a fingerprint mismatch makes it fall back.
