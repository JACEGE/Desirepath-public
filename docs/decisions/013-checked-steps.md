# 013 - Planned steps are compared with the task while they run

Status: accepted (2026-12-24).

## Problem

Haiku plans many steps in one call and does not think about them. That is where the speed comes from, and two kinds of
mistakes: it takes something else than the task asks for (the wish was fully booked, it took the next best and booked
that), and it acts on a page it had not seen when it planned (after the login another account was open than the one the
task means).

## Decisions

**Who checks** (`StepChecker` in core, `JevStepChecker` in decision). Jev answers one question per step, all in one
request: does the step do what the task asks on this page (`fits`), does it take something else (`differs`), or does
something else come first (`first`)?

**When** (`agent/src/steps/StepWatch.ts`). Two kinds of steps are asked about:

- a fresh plan's choices on the page the planner saw (options, radio buttons, checkboxes, one of several equal controls);
- the next step on a page the planner had not seen, once per page and plan.

The plan goes on meanwhile. Only Enter and clicks on buttons wait for answers that are still out, 600 ms at most. Links,
typing and choosing never wait. An error or a late answer counts as "fits". Without Jev nothing is checked.

**What an objection does.** The rest of the plan is dropped and Haiku is asked again with the objection, without
thinking. If the new plan keeps the step, it is asked once more, with thinking. If it still keeps the step, the step is
done. Until then, or until the step was undone or replaced (`agent/src/steps/settled.ts`), the objection stays in the
prompt, whatever else the planner is asked meanwhile. No step is objected to twice, and there are at most 4 objections per attempt (one answer can hold several). An
objection is no failure: it does not count as a plan without progress.

**When an answer counts.** `differs` from 0.70, `first` from 0.65. `first` counts only for the very next step, and not
when that step is itself a switch. An option without letters ("1005") is not asked about unless the task names one of
its neighbours: trying it is the only way to find out what it is.

**What cannot be had.** Disabled choices (radio buttons, checkboxes, options) are shown to the planner by name, without a
number. They are no candidates, so nothing can click them, and a step that names one fails with "is disabled on this
page" instead of going to the nearest name. Disabled buttons are not listed: most of them wait for a field.

**Final steps are held back** (`agent/src/steps/FinalCheck.ts`). Once anything was contradicted in a run, by an objection
or by the check of the parts (012: shown + nothing below 0.25, and "contradicts" likelier than "none"), all parts are
checked again right before a final step, on the page as it is then. If something still contradicts the task, the step is
not done, and Haiku has to correct it first, with thinking. The third time the run ends as not finished and names the
contradiction. Scripts and the cascade cannot do the step either (`ClickGate`). Final is what the gate for irreversible
clicks asks about, and what commits to a choice (book, reserve): the same list of phrases (`irreversible.ts`), but the
second group needs no confirmation by the user. Like that list it knows English and German only.

One mistaken contradiction does not lock a run: only the newest check counts. One that comes back each time does, and
the run ends without the step. In the recorded traffic (105 checks, 60 runs) such a contradiction was only found in
runs that had chosen the wrong thing (12 checks). A run nothing was said against pays nothing, others one request.

**A refused back button** (014) changed nothing, so the plan goes on when the element of its next step is there. The risk:
"back, Continue" then clicks the Continue of the page that was to be left.

## Data

Recorded requests of real runs (each plan's choices, and its first step as "next step") and 62 own cases in 8 languages.
Set on one half, the other half was asked once, after the values were fixed.

|                                            | set on   | held back |
| ------------------------------------------ | -------- | --------- |
| choices of successful runs, objected to    | 0 of 13  | 0 of 38   |
| next steps of successful runs, objected to | 0 of 10  | 3 of 94   |
| own correct steps, objected to             | 0 of 14  | 1 of 19   |
| own wrong steps, found                     | 13 of 13 | 15 of 16  |

The 3 of 94 are steps whose element was not on the page; the code never raises those, because it looks for the element
first and plans again anyway. The same questions over the complete recording (110 runs) with the rules as in the code:
0 of 53 choices and 0 of 95 next steps of successful runs objected to. The recorded next steps are a stand-in: the
pages a plan crossed without a planner call are not in the recording.

Mistakes of the recorded runs: the wrong bike `differs` 0.74 to 0.85, the deposit into the wrong account `first` 0.74 to
0.84 (0.64 in the first trial), and, only in the held-back part, "Yes" to a second citizenship the task rules out
`differs` 0.71 to 0.74.

An answer takes 130 to 290 ms. A page with a button to click waits 100 to 210 ms of it: with real answers and a scripted
planner, a run over two unseen pages took about 0.2 s longer. On a long form the answer should be there before the last
button (not measured).

## Trade-offs

- A choice that is wrong by a little ("the next direct train" and it takes the one after) can stay below the limit.
- A wrong objection costs one planner call, two when Haiku insists, the second with thinking.
- Buttons that are only links in disguise wait, too.
