# 020 - Which typed texts a repeat may type again

Status: accepted (2026-12-29). Changes one sentence of 011: a run is no longer thrown away because a text of the task was written in
another form.

## Problem

In the last full benchmark (run `jev1`, 50 repeats) 34 repeats ran without Haiku and took 1.0 s on average. The other 16 took
16.9 s on average, 89 % of the time of all repeats, and none of them used a single learned step. 12 of the 16 followed a first
run that had been right. Its route had not been stored or was not found again; the records do not say why.

One reason could be reproduced: a route was dropped as soon as one field got a text that is not word for word in the task, such as
`12/24/2026` for "24 December 2026".

## Rule

`agent/src/fromTask.ts` tells whether a text says nothing but what the task says. Such a text is stored and typed again without a question:

| Kept                                                            | Example                                                            |
| --------------------------------------------------------------- | ------------------------------------------------------------------ |
| a part of the task, whatever its case                           | as before, but a number only as a whole: `4` is not in "14 May"    |
| the same signs in other groups                                  | `1250` for "1,250", `Price (low to high)` for "price, low to high" |
| the same day, when the task writes day, month and year in a row | `12/24/2026` for "24 December 2026"                                |

Everything else still keeps the run from being stored: the planner's own words, an option the task only describes, a number or a sign
the task does not give, a field that was only emptied. A text has to stand in the task in one piece. A version that also took the words of
the task in any order chose "Table 4" again for "a table for 4 people", and 5 March for "5 people in March".

**Two tasks that differ in a sign.** The graph files a route under the words of its task, and until now it dropped every sign first. So "Find C++
jobs" and "Find C# jobs", "-5" and "5", "< 500" and "> 500", `5/12/2026` and `5.12.2026` were one task, and the second one was
answered with the route of the first. Now only signs that divide words are dropped (`GoalNormalizer.ts`).

## Tried on the same day and taken back: the planner's own words

The first version also kept texts and options the planner had chosen itself and asked Jev about them at every repeat. All tests were
green. An independent review found, each 3 of 3 times, with a Jev that has no objection:

| Task                                             | Repeat before              | Repeat of the first version |
| ------------------------------------------------ | -------------------------- | --------------------------- |
| "Answer the newest message", in own words        | answers the new message    | answers the old one again   |
| "Book the first free appointment", with a reason | Friday 8:00, which is free | Monday 9:00 again           |
| "for tomorrow", as a weekday in a list           | Saturday                   | Wednesday again             |
| Take out a voucher that has run out              | leaves the good one        | takes the good one out      |

It also wrote into the graph file what never belongs there: a recovery phrase shown on a page, a one-time password in Arabic digits, a
password the planner had made up.

**Why no patch:** a text of the planner's own is a sign that the task was not the same as its words. Whoever writes "Many thanks" has read
something first, and what was read may be another thing next time. A route holds what was chosen and not why.

## Not known

How many of the 12 repeats this brings back. The next benchmark prints for every repeat that needed Haiku why it did.
