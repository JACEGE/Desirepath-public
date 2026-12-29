# 020 - Which typed texts a repeat may type again

Status: accepted (2026-12-29). Changes one sentence of 011: a run whose text is not word for word in the task is no longer thrown
away.

## Problem

In the last full benchmark (run `jev1`, 50 repeats) 34 repeats ran without Haiku and took 1.0 s on average. The other 16 took
16.9 s on average, 89 % of the time of all repeats, and none of them used a single learned step. 12 of the 16 followed a first
run that had been right. Its route had not been stored.

A route was dropped as soon as one field got a text that is not word for word in the task: `12/24/2026` for "24 December
2026", the option `Price (low to high)` for "cheapest first", a cleared field, a friendly message. The records do not say which
of the 12 were lost for this reason; it is the one that could be reproduced.

## Rules

`agent/src/textOrigin.ts` tells what a typed text is made of:

| Typed text                                                                                         | Stored | At the repeat                                               |
| -------------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------- |
| the words and numbers of the task in any order and form: dates, `1250` for `1,250`, a grouped IBAN | yes    | typed again                                                 |
| an option of a list                                                                                | yes    | chosen again if its words are the task's, else Jev is asked |
| words the planner chose itself                                                                     | yes    | Jev is asked first                                          |
| a number the task does not give: read off a page, computed, or taken from today's date             | no     | the planner does the task again                             |
| a password the planner made up                                                                     | no     | the planner does the task again                             |
| the value of a variable                                                                            | never  | its name is stored, as before                               |

Jev gets the question of 013, one step at a time (0.2 s): does this step do what the task asks on this page? An objection, an
error or no Jev hands over to the planner before anything is typed.

A field that was emptied counts as the task's own text.

## What it costs, and what can go wrong

- A repeat with texts of the planner's own takes 0.2 s more for each of them. Before, it took a whole new run.
- An option whose name says nothing about why it was chosen ("Standard" for "the cheapest") rests on Jev when the page has changed.
- Words read off a page without a number in them ("Dear Mrs Miller") are taken for the planner's own. Jev sees the page and the
  task, but how often it notices another name was not measured.
- The graph file can now hold sentences the planner wrote.

## Not known

How many of the 12 repeats this brings back. The next benchmark tells: repeats without a Haiku call, 34 of 50 before.
