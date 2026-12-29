# 011 - A goal is a proved route, not an end state

Status: accepted (2026-12-23). Replaces section 1 of 003.

## Problem

1. The planner's `done` was believed as soon as one step had run. A run that filled a look-alike page was called done,
   its end state was stored as the goal, and the next run repeated it without a model.
2. A goal was only an end state, and replay took the cheapest way there. A goto to the cart page skipped "Add to cart":
   on a cart page with other controls when empty this ended in a handoff that started over, on one with the same
   controls it would have been a false success.
3. Pages that load in several looks were recorded in one look and met in another; replay then gave up at once.

## Decisions

**Verdict** (`agent/src/done/`, `ClaimCheck`). The planner answers `done | PART | PROOF`, one line per part of the task, the
implied ones included. PROOF is the number of a done step or words of the page. Before it is believed the page is read
again, and code checks:

- Every wish of the task (cut at commas, "and", "then", sentence ends) has a line or a step of its own. One line does not
  speak for two wishes unless its evidence does.
- A cited step worked. Quoted words stand next to each other on the page (cells of a row: near each other), were not there
  when the run began, and, for a part that changes something, not when that page was first opened either. Words that were
  there count if a step that worked is about them. On a page where nothing was changed since it opened, all it says counts: reaching it was the deed. The name of a button nobody pressed proves nothing.
- An order is proved by values: the page lists them in a row (equal distances among values of their kind), and they run the
  way the task asks. Numbers, dates, ages and names are compared; "most popular" has no values and falls back to its step.
- The page does not contradict: no new open question in a dialog, no new message about a problem, no error status.

With doubts the planner is told exactly which and goes on working. The run ends as not successful when it claims again
without having done anything, sees no way forward, or its third claim fails. If only circumstances are odd (a thing the
task names was never found, the run went back from this page before, words of the task were said to ask for nothing), the
second claim counts but the run is `doubtful`. Without doubts there is no extra call.

**What is stored** (`memory/src/routing/goalRoute.ts`, table `goal_routes`). The loop-erased steps of a run that ended in
success without doubts, replayed steps before a handover included, dead ends that recovery left excluded. Not stored:
doubtful runs, and runs that typed a text neither the goal nor a variable holds (which ones count as from the goal: 020). With the route go the state the page
settled in and those proofs that can be read on that page (variable values masked; digits are ignored when comparing).

**Replay.** Only the leading steps that just navigated may be replaced by a cheaper way (Dijkstra, goto). From the first
step that changed something, or changed the page without changing its URL, the recorded steps run in order, none skipped
and none repeated. After each step replay waits up to 2 s for the control the next step needs. Success needs the
settled state, the stored proofs (a sorted list with the same values in the same order), a page that does not contradict,
and the caller's `isDone`, if there is one. What happens without stored proofs: 015.

**Healing.** If replay cannot finish or prove the goal, the planner continues with the replayed steps in its history. When
that run succeeds, the routes that were tried are dropped and the new one is stored.

## Trade-offs

- Goals learned before migration 4 are learned again. The file is copied once before it is migrated (`<file>.v3.bak`), the old
  table stays, and a file of a newer program version is refused with a clear message.
- A route that sets cookies on every click cannot be shortened by a goto. It is replayed as recorded.
- A proof that changes from visit to visit (a random quote) costs a handover, usually one planner call.
- A task that tells a story ("My train was late. Request ...") costs one extra call and is not stored.
- Words prove less than meaning: a step the planner cites for a part it has nothing to do with is believed, and a planner that takes a look-alike page for the right one, and never doubted it, can still
  quote that page. Nothing in the code can tell.
