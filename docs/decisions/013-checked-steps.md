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

**When** (`agent/src/steps/StepWatch.ts`). Three kinds of steps are asked about:

- a fresh plan's choices on the page the planner saw (options, radio buttons, checkboxes, one of several equal controls);
- the next step on a page the planner had not seen, once per page and plan;
- on such a page every further choice, too, and every button. A second request beside the first asks ahead about those that
  come before the next step that may leave the page. What it says about a step counts only once that step comes.

A page is new when its controls change, also when a button only added a form below: something else may have to be chosen
there first. The one exception is a list the run fills itself (`onlyEchoes.ts`, 018): while nothing is gone, every control that came
carries a text the run typed and no other word is new, the steps on the controls from before are not asked about again. An
earlier version called every page the same that had lost no word. It let through a transfer from the wrong account, a wrong
answer in a form of several steps, and wrong tabs and menu items (one review, 3 or 4 of 4 runs each).

Typing waits for its answer, too: a field may save what is typed at once.

Asked about is the control that was found, not the name in the plan: a plan says "Small", the page only has "Medium".

**How long an answer holds** (`Comparisons.ts`, `samePlace.ts`). As long as the page asks the same: the same address, no word it
showed is gone (numbers aside), and no button that stands alone has led on. The answer about such a button holds for pressing it
again, until something is added to the page. So three questions with the answers "Yes" and "No" at one address are three questions,
also when the old ones stay above, and a plus button that is pressed four times is asked about once.

The plan goes on meanwhile. A step that was asked about waits for its own answer; Enter and clicks on buttons wait for
all answers that are still out; 600 ms at most, once per request however many steps it holds. A late answer is waited for once by its own steps and can still be heard
later, until a button has waited for it. An error or a late answer counts as "fits". Without Jev nothing is checked.

**What is missing is told** (below, "Doubts").

**What an objection does.** The rest of the plan is dropped and Haiku is asked again with the objection, without
thinking. If the new plan keeps the step, it is asked once more, with thinking. If it still keeps the step, the step is
done. Until then, or until the step was undone or replaced (`agent/src/steps/settled.ts`), the objection stays in the
prompt, whatever else the planner is asked meanwhile. No step is objected to twice at one address before a button leads on, and
at most 4 answers with objections count per attempt. An objection is no failure: it does not count as a plan without
progress.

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

**The gap this closed (24.12.2026).** Only the next step was asked about on an unseen page, by the name in the plan. Local pages,
scripted planner and checker, an answer takes 0.2 s:

| Case                                                  | before             | now                |
| ----------------------------------------------------- | ------------------ | ------------------ |
| the second choice is wrong ("Large" for "Small")      | reserved           | found              |
| the same with plain buttons instead of radio buttons  | reserved           | found              |
| the page has no "Small", the nearest name is "Medium" | reserved           | found              |
| a wrong answer to the second of three alike questions | sent               | found              |
| 10 choices on an unseen page                          | 1 request, 0.2 s   | 2 requests, 0.2 s  |
| the same, and every click changes the controls        | 11 requests, 2.2 s | 12 requests, 2.2 s |

A request costs about $0.0001. Two reviews of earlier versions found mistakes that are tests now: an answer about a later question
stopped a right plan (4 planner calls instead of 2), one answer with four objections used up the limit, a wrong answer passed when
the old questions stayed on the page, and a slow answer was waited for once per step.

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

## Doubts

The check of the parts (012) said "nothing shows that this was done", the planner planned exactly that, and the step
check, which did not know, objected to it as `differs`. The planner undid it, the undo was objected to as well, and the
steps ran out. So the doubts of the last turned-down claim go with every step check until the next claim, as
`found_missing` in Jev's state (`StepCheckRequest.missing`; masked like all of it, and named as data). `differs` comes
from the question that knows them; `first` from the question as before, because knowing them lowered it (below the limit
for one recorded wrong account). A next step is therefore asked with two requests side by side while a doubt is open.

Replayed against Jev (24.12.2026, 5 to 10 repetitions, 0.06 dollars in all), `differs`:

| step                                                      | without doubts                | told        |
| --------------------------------------------------------- | ----------------------------- | ----------- |
| recorded right step that was objected to (5 requests)     | 0.47 - 0.79, 17 of 25 at 0.7+ | 0.00 - 0.02 |
| recorded undo of it (3)                                   | 0.92 - 0.97                   | 0.98 - 1.00 |
| recorded wrong bike (23), doubt on the same or other part | 0.72 - 0.90                   | 0.82 - 0.95 |
| own: another person, another row, doubt open              | 0.90 - 1.00                   | 0.89 - 1.00 |
| own: another value of the doubted part ("Done")           | 0.59 - 0.70, 1 of 5           | 0.33 - 0.55 |
| right step, the doubt is about another part               | 0.69 - 0.83                   | 0.71 - 0.78 |

Four other wordings (the doubts in the instructions, or a fuller sentence or criterion) were no better. A constructed
"deposit instead of withdrawal" stayed below 0.7 with and without doubts.

**Waiting.** A radio button was clicked before its answer in all runs that were recorded with it. Waiting for a step's
own answer adds at most the answer time (median 0.2 s) per such check; over the recorded runs at most 0.7 to 2.2 s per
run on average. That counts every answer in full, although finding the element and a later button had spent part of it.

## Trade-offs

- A choice that is wrong by a little ("the next direct train" and it takes the one after) can stay below the limit.
- A wrong objection costs one planner call, two when Haiku insists, the second with thinking.
- While something is missing, a wrong value for exactly that can pass the step check; the check of the parts sees the
  page afterwards. The parts found contradicted before a final step are not told.
- Buttons that are only links in disguise wait, too.
- A card whose words change with every click ("1 adult", "2 adults") is asked about each time, 0.2 s each. So is every choice on
  a page whose words change by themselves (a ticker).
- Not covered: a radio button that goes on by itself to a question that differs only in numbers, to one that is added below the old
  one, or to one that is answered with the word that was objected to just before. For a select, asked about is the option in the
  plan, not the one that is found for it.
