# 018 - Faster first runs: what was built, and two shortcuts that were taken back

Status: accepted (2026-12-24). Extends 012 (who believes a "done"), 013 (which steps are checked) and 003 (when a page counts as
settled). Both shortcuts under "Taken back" were finished, tested and measured before two independent reviews broke them.

## Problem

A first run is where Stagehand is on a par with us: 6.4 against 7.3 s in the median, 10.7 against 10.2 s in the mean (8 of its
runs were cut off by our old limit). Repeats are far ahead. Of a first run that is not one of the hard tasks half is Haiku, a
tenth Jev, and more than a third is waiting for the browser.

## Built

**The parts are checked while the planner is asked** (`agent/src/PlanLoop.ts`, `done/PartsAhead.ts`). A run used to end with a call of
Haiku that only said "done" (0.7 to 0.9 s) and then with Jev's check of every part of the task (0.2 s). Haiku now closes a plan
that completes the task with a last line `done`. After such a plan, once every line of it was carried out, both are asked at the
same time. Haiku's "done" is needed as before, the page is read again after it, and Jev is asked again when it says something else
by then. The line counts only as the very last one and when no step was cut off, unreadable or beyond the 15 a plan may have.
Written too early it costs one Jev request ($0.0001) and nothing else.

**A list that only got what the run typed is no new page for the step check** (`steps/onlyEchoes.ts`, 013). Every entry made the page a new
one, so adding three entries and ticking one stood still for Jev five times. Now a page counts as known while nothing on it is
gone, every control that came carries a text the run typed, and no other word is new. Enter was asked about twice, ahead
and again when it came: the answer was filed under the field and looked up under "Enter in the field" (`Comparisons.ts`).

**No pause when a hidden view is shown** (`routeSettle.ts`). A page that holds all its views and only shows or hides them keeps its text, so
every tab was given another 100 ms to render. With nothing on its way, a line that was not shown before is enough. One that is
only gone is not: a menu closes at every click while the view still loads.

First runs in the lab: agent code of both versions, pages on this machine that answer after 100 ms, models that answer at the
pace measured in recorded runs (Haiku 0.7 s and 3 ms per token, Jev 0.18 s), medians of 2 or 3 runs, seconds.

| Task                                        | b744145 | now  |
| ------------------------------------------- | ------- | ---- |
| Sign in                                     | 2.47    | 2.30 |
| Form with 14 fields                         | 2.74    | 2.54 |
| To-do list, three entries                   | 3.15    | 2.41 |
| Shop, five pages                            | 3.56    | 3.38 |
| Three links, asked at every page            | 3.67    | 3.53 |
| Three links, one name guessed wrong         | 3.90    | 3.77 |
| App that loads its views                    | 3.26    | 3.06 |
| Table to be sorted                          | 5.04    | 4.82 |
| Three links, slow pictures and an ad script | 9.2     | 9.0  |

A repeated step takes 69 instead of 150 ms in the speed test (median of 40), because its pages work with hidden views.

## Taken back

### Jev ends a run alone after a link

The idea: when the last step of a complete plan only opened a page and nothing that was sent is open, Jev's check alone ends the
run. It saved 0.7 s on runs that end with a link. What the reviews found, old version right and new version wrong in every run:

- The page shows the right heading and 0.5 s later sends the browser to the sign-in, or says that its content could not be
  loaded. The run had ended by then, was stored, and its repeat said "done", too.
- Something sent earlier fails 0.7 s later: a link to `#` that saves, a select that saves itself, a form that led to another
  address, a save of the plan before.
- Links that do something: `/rooms/5/book`. 68 of 73 sample addresses passed as harmless.
- One wrong answer of Jev became permanent, because the repeat asks nobody.
- Asking Jev before the last step was done could hold that step back for good ("Not reserved yet" was taken for a contradiction).

**Why no patch:** Haiku's 0.75 s were never only thinking time. They also were the time in which a page could show that something went
wrong, and Haiku was the second reader. Every rule that made the shortcut safe again took back most of what it saved.

### Acting while a page is still loading

The idea: go on once the document is there and no data is on its way, instead of waiting for the load event. On a page with slow
pictures and an ad script the lab run went from 9.2 to 3.3 s. Seven safeguards were built for it (a control is only used once
something listens to it, a missing control is looked for again, final steps wait, and so on). What the review found:

- **Wrong item, then "done".** Another site's script adds, sorts or removes items while Haiku thinks, or between the look and the
  click: 9 of 9 runs took the wrong one, before 0 of 9.
- **Typed text is lost and the empty form is sent.** A script takes the form over late, as with real React from a CDN: 12 of 12, before
  none. "Something listens to it" does not tell whether the right thing listens.
- **Lost clicks** on 11 of 12 kinds of pages, before none. A late text then counted as the effect of the click.
- **Half pages were stored** as the goal, so that repeats needed the model again.
- The run could throw, or wait without end, when a page moved on or never finished loading.

**Why no patch:** what is on a half page is not wrong, only not settled, and nothing in the page says so. Each safeguard closed one way to
be wrong, and the review found the next one.

**What stays of it:** Haiku may _think_ early, as long as nothing is _done_ early: ask when the content is there, wait for the load event
beside it, and use the plan only if the whole page asks the same question. That can be no worse than today and saves up to
Haiku's 0.7 s per question on heavy pages. Not built; the prompt is in `docs/roadmap.md`.

The rejected code is `docs/combination/early.patch`, the pages that broke it are in `docs/combination/lab.patch`.

## Not known

Nothing here was run with the real models or on real sites. How often Haiku closes a complete plan with `done`, and whether the two
new sentences in its prompt change anything else, has to come from the next benchmark (`docs/benchmark.md`).
