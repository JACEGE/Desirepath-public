# 012 - The parts of a claim are checked by Jev

Status: accepted (2026-12-24). Changes the verdict of 011 when a `TYPESAFE_API_KEY` is set; without Jev 011 holds as it is.

## Problem

The planner had to write `done | PART | PROOF` for every part of the task. Its first claim was usually too short, was turned
down, and a second call with thinking followed: 10-12 s on a form that took 2.7 s to fill in. Some correct runs were turned
down in the end, because words of the task and words of the proof did not match.

## Decision

The planner only answers `done`. Who proves it:

1. **Code cuts the task** (`done/cutTask.ts`) at sentence ends, commas and "and"/"then" in some languages. Quoted text
   and "19. Juli" stay whole. Missing a cut only makes the check coarser.
2. **Code collects what may count as proof** (`done/partProofs.ts`): steps that worked, pieces of the page text that were not
   there when the run began, boxes with their state. What is not offered cannot be chosen.
3. **Jev chooses** (`decision/src/parts/JevPartChecker.ts`, interface `PartChecker` in core): one request, one question per
   part, asked with the whole sentence around it: "has already started" alone does not tell who or what. Options are those proofs, `contradicts`, `none` and `nothing` (a reason, a condition or an alternative that
   did not come up).
4. **Code decides** (`done/partDoubts.ts`):

| Jev's answer                            | verdict                                                                                |
| --------------------------------------- | -------------------------------------------------------------------------------------- |
| shown, or `nothing`, is 0.7 or more     | the part is done                                                                       |
| neither, but both together 0.25 or more | the planner is asked about this part; a proof that passes the checks of 011 settles it |
| both together below 0.25                | the planner is asked, and its word is not enough: only new steps help                  |

`Shown` is the sum over all proofs. Half shown and half `nothing` is a doubt: that is how Jev answers for a wish that only
tells what is the case now ("she has already started", "it is paid") and was passed over.

Still in code only: the values of a sort order (the planner names them with its `done`), open questions in a dialog,
messages about a problem, error status, a page the run had left as wrong.

The planner is told which part is in doubt and which step or text seems to contradict it. The second claim in a row is asked
for without thinking, the third with thinking, then the run ends as not successful. When Jev fails, the planner gets
the prompt of 011 from then on, and the claim it made without proofs is not held against it.

**Replay** stores the page texts Jev chose, cut down to the words about the part, and checks them as before.

## Measured (2026-12-24, claims replayed offline against the real Jev)

"Accepted" = at once, or after the planner's second answer. For the recorded runs of the benchmark that is the answer Haiku
really gave then; for the written ones the worst case, a planner that insists on the likeliest proof.

| Final claims                       | n   | accepted before | accepted now | of these at once |
| ---------------------------------- | --- | --------------- | ------------ | ---------------- |
| recorded, correct                  | 70  | 50              | 70           | 62 (before: 26)  |
| recorded, wrong                    | 5   | 3               | 1            | 1                |
| written in four languages, correct | 18  | 14              | 18           | 17               |
| written in four languages, wrong   | 34  | 25              | 7            | 1                |

One request took 0.17 s (median, 95 % below 0.23 s) and about 1800 tokens. The same question is answered up to
0.15 differently each time (4 repetitions of 187 parts), hence the room between 0.58, the highest passed-over wish, and 0.7.

### Wishes that only tell what is the case

First version: the part alone, settled by shown + `nothing` >= 0.7. Counted: runs in which Jev left a part in doubt.

| Runs                                            | first version | sentence  | sentence, either 0.7 |
| ----------------------------------------------- | ------------- | --------- | -------------------- |
| recorded, correct (70 + 59 + 10)                | 11 + 9 + 1    | 2 + 4 + 0 | 4 + 5 + 0            |
| "has already started" passed over, recorded (4) | 0             | 2         | 4                    |
| written, tuned on: correct (7), wrong (7)       | 0, 7          | 0, 7      | 0, 7                 |
| written, held back: correct (7), wrong (7)      | 1, 5          | 1, 4      | 1, 5                 |

Tried and left out:

- Counting a spread answer (likeliest option below 0.5) as a doubt: 32 of 70 and 30 of 59 correct runs would be asked about, since
  a step and the page text it led to share the probability.
- Offering "still in another state" as part of `contradicts`: 0.10-0.15 instead of 0.03-0.09 for the row that still said
  "Open", but 13 instead of 5 of 59 correct runs in doubt.
- Cutting the page text at the rows of a table: better to read, the same verdicts.

## Trade-offs

- A wish that is only implied can still be missed when the page has words close to it: "has brought back the atlas" counted as
  shown (0.90) by the new due date of another book, and "has already started" (0.87) by a form that lists all states without the
  chosen one. A planner that insists with a text of the page is believed after one question.
- With the sentence around it Jev looks less closely at a detail inside the part: a return ticket for "book me a single ticket"
  counted as shown with 0.59-0.71 instead of 0.38-0.43 (7 repetitions), so now and then it passes.
- A detail that shows nowhere is not always missed: "pay into the account kept in pounds" counted as shown (0.99) by a deposit
  whose page did not say which account it was. That has to be caught before the step.
- An order asked for in another language than English is judged by Jev, not by comparing values.
