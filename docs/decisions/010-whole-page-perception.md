# 010 - Whole-page perception, Enter, and a trimmed list for big pages

Status: accepted (2026-12-12). Changes 001 (reachability is no longer "inside the viewport"); the irreversible gate of 008 now also judges Enter.

## Problem

Seen on real sites at 1280x720: perception kept only what was inside the current viewport and the agent had no way to scroll, so
the link "Form Authentication" (y=1034 on the-internet.herokuapp.com) and the search field of practicesoftwaretesting.com (y=868)
were never candidates and every rung answered "none". A todo app (type, Enter, type the next) ended after one step because no action
pressed Enter and a filled field was never offered again. Sortable `<th>` headers (a listener, no role, no `onclick`) were invisible.

Stagehand (MIT) hands its model the accessibility tree of the whole page and scrolls the target into view when it acts. This is the same
idea with our own implementation: offer the whole page, scroll at action time.

## Design

### Perception (A, E)

`reachabilityFragment.ts` now answers `REACH_NOW`, `REACH_LATER` or `REACH_NO` per exposed element:

- **Now**: the part of the box inside the viewport and inside every clipping (overflow) ancestor is hit by `elementFromPoint` at the center or an inset point.
  Hit = offered as before. Not hit = covered = dropped (modal, overlay, sticky bar).
- **Later** (`status.offscreen = true`): nothing of the box is visible, but scrolling can bring it in: it lies inside the scroll range of the document
  and of every scrolling ancestor, is at least 3x3 px, and every clipping ancestor is at least 3x3 px. `left:-9999px`, `top:-40px` skip links, collapsed
  menus (`max-height:0`), `overflow:hidden` carousels (hidden/clip containers only show what is inside their own box) and fixed elements outside the
  viewport stay out. Elements in a scroll container are offered.
- **Modal**: with an open modal (`dialog:modal`, a visible `aria-modal="true"`, or a viewport-sized fixed/absolute layer at one of five sample points) a
  "later" element must sit inside it. Elements behind a dialog are never offered, also not the ones below the fold.
- `offscreen` is a status flag the models never see. It is stripped from the field-state signature (`statusSignature`) and from the block key, so a scroll
  is neither progress nor a reason to re-open blocked candidates.

**Action time** (`fastClick.reveal`): before a click, fill, select or Enter the element is scrolled into view (`center` when it is not fully inside the
viewport, `nearest` otherwise; `behavior: instant`) and hit-tested again. Covered after scrolling: a click gets 1.5 s to uncover (a closing spinner; Playwright
also retries other scroll alignments under sticky headers), a fill/select/press fails at once. A failed step is `action failed`, the candidate is blocked, no effect.
Note that `locator.evaluate` with a string runs it as an expression (a function value becomes `undefined`), so the old fast-click check never fired; `reveal` passes a real
function.

**Script-only clickables** (`scriptClickFragment.ts`, role `generic`): an element with its own short text (1..60 chars, at most 3 child elements), no interactive
descendant and no interactive ancestor, and either a sortable-table header (`th`/`columnheader` with `aria-sort`, or in a table whose class or id contains "sort")
or `cursor: pointer` while the parent's cursor is not (the pointer starts here). `P`, headings, images, labels, table structure are excluded. Counts
(1280x720): herokuapp `/` 0, `/tables` 12 (the six headers of each table), practicesoftwaretesting 0, playwright.dev 0, class-locator 0, so no flood. The pointer
tile of the old blind-spot fixture is now a DOM candidate instead of a blind region.

Perception cost: the context text of repeated names is read once per card and skipped for boxes larger than 300 chars (it cost 1.5 s on a page with 1100 links), and the id
attributes are written after all layout reads.

### Large pages (B)

`decision/src/selection/selectCandidates.ts` is used by the LLM rung (limit `DEFAULT_MAX_CANDIDATES` = 100) and by Jev (254): up to the limit all candidates are shown.
Above it: half of the room goes to the best word matches with the goal (weight 3) and the last steps (weight 1; name, label and placeholder), each word weighted by
`ln(1 + N / df)` so words most links share ("locator" on the Locator API page) count little and "textContent" counts a lot. Words are lower-cased, stop words dropped, lightly stemmed, neighbouring
words also joined ("log in" gives "login"). A sixth each goes to form controls, landmark regions (`navigation`, `banner`, `search`; `Candidate.landmark`) and viewport candidates, with no
word match needed. The rest is filled by relevance, then DOM order. The output keeps DOM order. The count of omitted candidates goes to the model: a sentence before `<page>` for the LLM,
`state.not_listed` for Jev. Nothing is cut silently. `prefilter.ts` of Jev is gone.

### Press (C)

`Action.kind` and `CandidateAction`/`HistoryEntry.kind` gain `press`: Enter in a text field, nothing else (no key parameter, so no general keyboard). The loop offers it as a second
candidate `<id>:enter` (same element and locator, `actions: ["press"]`) for the DOM text field the last step typed into (`LoopGuard`, `pressOffer`), so every rung can pick it with
the existing "candidateId" answer and no schema change. The decision prompt explains it. `ActionResolver` makes `{kind:"press", target}` (no value), `Executor` runs `locator.press("Enter")`,
history says "pressed Enter in ...", the trace/graph store the edge, replay runs it (`EdgeRunner` finds the field by locator and role like any element), `StepActor` flags it as form-state
change (side effect, so loop erasure keeps it, and recovery treats it as not repeatable).

**Gate.** `clickRisk` judges Enter like a click on the form's submit controls: perception records `Candidate.form.submits` for text fields inside a `<form>` (names of up to 5 submit
controls: `button` without type, `type=submit`, `type=image`; `""` = no readable name). Enter is denied (`confirm` asked, default deny) when the field's own name or any submit name matches an irreversible
phrase ("Pay now"), and fails closed when a submit control has no readable name (two letters/digits, same rule as unlabeled visual controls, reason "form submit control without a readable label").
A field outside any `<form>` is judged by its own name only; a form without a submit control by its field name. `DenialLog` keeps "Enter in X" apart from "X" (a denied Enter
does not hide the field). Replay asks again with the stored `press` action and the live field's `form`.

### Repeated fills (D)

`RunHistory.alreadyDone` keeps a filled field closed until the page moved on: a click or Enter was recorded after the fill AND the state differs from the one the fill ended in. A field
that is empty again is always offered. This re-opens a todo input that keeps its text after Enter (list grew) without the old saucedemo loop (15 fills of the username: a fill never re-opens
another field, and a re-fill with no effect is blocked by the block key).

### Fingerprint and graph (F)

The fingerprint is now `version: 2` (`FINGERPRINT_VERSION`): the sorted multiset of every exposed candidate. It does not depend on the scroll position (`offscreen` is not
hashed). A page where a sticky layer hides some elements at one scroll position and not at another can still differ; replay starts from the same scroll position as the run
it learned from. Version 1 stays readable. Migration 3 of the SQLite store deletes version-1 transitions and (version-less) goal targets and state URLs: their hashes cannot be
recomputed and can never match a version-2 state, so they would only be dead weight. Replay scrolls before it clicks (`reveal`), run 2 stays at 0 model calls.

## Numbers

1280x720, Chromium, median of 3 perceptions; tokens = (system prompt + user text) / 4 for the LLM rung's list.

| Page                                  | Candidates before -> after | Perceive ms before -> after | Prompt tokens before -> after | Target perceived before -> after                 |
| ------------------------------------- | -------------------------- | --------------------------- | ----------------------------- | ------------------------------------------------ |
| the-internet.herokuapp.com/           | 26 -> 80                   | 9 -> 20                     | 571 -> 1310                   | no -> yes                                        |
| .../tables                            | 15 -> 31 (12 script-only)  | 5 -> 11                     | 646 -> 1084                   | no -> yes                                        |
| practicesoftwaretesting.com           | 23 -> 104 (4 omitted)      | 7 -> 26                     | 545 -> 2000                   | no -> yes                                        |
| playwright.dev                        | 17 -> 49                   | 6 -> 14                     | 462 -> 979                    | yes -> yes                                       |
| playwright.dev/docs/api/class-locator | 54 -> 1104 (1004 omitted)  | 82 -> 250                   | 930 -> 2672                   | no -> yes (a DOM-order cut of 100 would miss it) |

Live (`wholepage.live.test.ts`; Jev ranker then Haiku; public practice sites; 1280x720). Before the change every one of the first four targets was missing from the
candidate list, so every rung answered "none" (measured above, no model call spent on it). After:

| Goal                                       | Run 1 (learn)                                                                           | Run 2 (replay)                          |
| ------------------------------------------ | --------------------------------------------------------------------------------------- | --------------------------------------- |
| herokuapp: open Form Authentication        | success, 1 step by Jev, 0 Haiku calls, 0.9 s                                            | success, 0 model calls, 0.55 s          |
| herokuapp /tables: sort by last name       | success, 1 step (`generic` header "Last Name") by Haiku, 2.2k prompt tokens             | not run                                 |
| todomvc: add two items                     | success, 4 steps fill/press/fill/press, all picked by Jev, 2 Haiku calls (text filling) | not run (literal values are not stored) |
| practicesoftwaretesting: search for pliers | success, fill + click "Search" (2 steps, 2 Haiku calls, 8.1k tokens in total)           | success, 0 model calls, 0.3 s           |
| playwright.dev: open the Locator API page  | success, 4 steps by Haiku (it went API, Docs, API, Locator), 9.7k tokens                | not run                                 |
| saucedemo: log in                          | success, 3 steps                                                                        | success, 0 model calls, 0.15 s          |

15 agent runs (two were wasted on a goal check that was already true at the start and on a search value that was a literal), about 0.047 USD (tokens read from the API responses,
priced at 1/5 USD per million input/output tokens).

## Limits

- A sticky/fixed layer that covers an element in the viewport still drops it at that scroll position (a bar over the bottom of the page), so the set can differ a little
  between positions. Covered elements are not "scrolled out from under" before perception.
- Enter is only judged by the field and its `<form>`. A field with a script-driven submit and no `<form>` (a React checkout built from `div`s) is judged by its own name only.
- Script-only detection is a heuristic (cursor, short text, sortable table). An effect that changes only table cells or other non-candidate text is "no visible change" to the loop
  (a sorted table), so the step is blocked afterwards although it worked; the goal check, not the progress check, ends such a run.
- `textarea` also gets an Enter offer (Enter there only adds a line). Iframes and shadow DOM are as before (hybrid perception, ADR 007).
