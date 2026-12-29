# 022 - The planner is asked while a page still loads, and nothing else happens early

Status: accepted (2026-12-29). The safe half of what 018 took back.

## Problem

After a click that opens a page the run waits until the page is whole and only then asks Haiku, which needs another 0.75 s. On a page with
slow pictures and an ad script the browser waits for seconds that Haiku could use to think.

018 records why the run must not _act_ on such a page: what is on it is not wrong, only not settled. A question is
no action. It can be thrown away.

## Rules

`agent/src/EarlyQuestion.ts`, `LlmPlanner.ahead`:

1. **When.** Only after the last step of a plan that does not say it completes the task, only when that step opened a new document,
   and only when that document is still loading 150 ms after its content was there. A page that is whole sooner costs nothing.
2. **What.** The page is looked at once without writing anything into it, neither the marks a normal look leaves nor a note in history,
   graph or page log. The question is built as it will be built later, with the last step counted as done.
3. **What counts.** Once the page is whole, it is looked at as always and the question is built again. If the model would read exactly the
   same words, the early answer is taken and its element numbers are read against the page as it is now. Otherwise the question
   is asked anew, and this phase of the run never asks early again. The same when the page sends the browser on.
4. **What may go on at once.** Only a plain link to another page: the browser follows it without any script. Before a button or a field is
   used, and before a "done" is believed, the run waits until the page has been whole for 0.8 s, about as long as before.

## Why rule 4

The first version went on at once whatever the answer was. All 1,100 tests and the 41 trap files of 018 were green. An independent review
then found what the time was good for, on pages that load slowly:

| Page                                                                            | before  | first version           | now     |
| ------------------------------------------------------------------------------- | ------- | ----------------------- | ------- |
| A button that gets its script 80 to 650 ms after `load` (islands, late scripts) | 3 of 3  | 0 of 3, at 80 ms 2 of 3 | 3 of 3  |
| A page that ends the run, its picture 0.2 s late                                | 2.07 s  | 2.73 s                  | 2.07 s  |
| A page that sends the browser on three times                                    | 2 calls | 5 calls                 | 3 calls |

## Measured (2026-12-29, lab of 018, seconds)

| Task                                        | before | now  |
| ------------------------------------------- | ------ | ---- |
| Three links, slow pictures and an ad script | 9.00   | 7.56 |

It saves up to one answer (0.75 s) for each question in the middle of a run that is answered with a link. Other lab tasks load in less
than 150 ms and are not touched.

## What it costs

A question that turns out wrong is paid for: about $0.0004, at most once per phase. Whether a cancelled call is billed is not known.

## Not known

A link counts as plain by its address alone. If a late script turns it into something else, it is followed all the same.

How many real pages load for longer than 150 ms after their content is there, and on how many of them the content stays the
same. The time log of the next benchmark tells how long pages settle.
