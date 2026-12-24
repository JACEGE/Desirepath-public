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
   part. Options are those proofs, `contradicts`, `none` and `nothing` (a reason, a condition or an alternative that
   did not come up).
4. **Code decides** (`done/partDoubts.ts`):

| shown + nothing | verdict |
| --- | --- |
| 0.7 and more | the part is done |
| 0.25 to 0.7 | the planner is asked about this part; a proof that passes the checks of 011 settles it |
| below 0.25 | the planner is asked, and its word is not enough: only new steps help |

Still in code only: the values of a sort order (the planner names them with its `done`), open questions in a dialog,
messages about a problem, error status, a page the run had left as wrong.

The planner is told which part is in doubt and which step or text seems to contradict it. The second claim in a row is asked
for without thinking, the third with thinking, then the run ends as not successful. When Jev fails, the planner gets
the prompt of 011 from then on, and the claim it made without proofs is not held against it.

**Replay** stores the page texts Jev chose, cut down to the words about the part, and checks them as before.

## Measured (2026-12-24, claims replayed offline against the real Jev)

"Accepted" = at once, or after the planner's second answer. For the recorded runs of the benchmark that is the answer Haiku
really gave then; for the written ones the worst case, a planner that insists on the likeliest proof.

| Final claims | n | accepted before | accepted now | of these at once |
| --- | --- | --- | --- | --- |
| recorded, correct | 70 | 50 | 70 | 53 (before: 26) |
| recorded, wrong | 5 | 3 | 1 | 1 |
| written in four languages, correct | 18 | 14 | 18 | 17 |
| written in four languages, wrong | 34 | 25 | 6 | 1 |

One request took 0.17 s (median, 95 % below 0.23 s) and about 1800 tokens. The same question is answered up to
0.15 differently each time (4 repetitions of 187 parts), hence the room between 0.63, the highest wrong part Jev had
noticed at all, and 0.7.

## Trade-offs

- A wish that is only implied can be missed: "has already started" counted as shown by opening the ticket, whose state nobody
  had changed. The words of the old check caught that one.
- A detail that shows nowhere is not always missed: "pay into the account kept in pounds" counted as shown (0.99) by a deposit
  whose page did not say which account it was. That has to be caught before the step.
- "Nüsse" ticked for "verträgt keine Nüsse" (allergic to nuts) reads like a contradiction to Jev (0.53 shown): one short extra call.
- An order asked for in another language than English is judged by Jev, not by comparing values.
