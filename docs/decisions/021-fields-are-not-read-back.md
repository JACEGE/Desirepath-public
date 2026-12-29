# 021 - Fields are not read back before a button (tried and taken back)

Status: rejected in this form (2026-12-29).

## Problem

A field can change what was typed without a word: a number box that allows at most 10 shows 10 for 12, a new country empties the
city that was chosen before. The planner does not see it, because a page is shown to it without the values of its fields. The run
presses the button and calls the task done. Reproduced on local pages; how often real sites do this is not known.

## What was built

Every field that was typed into was read again before the next button or Enter. When it showed another number, or lost its text, the
button was not pressed and the planner was told `the field "Bags" shows 10 instead of "12"`. Texts that were only written in another
way (`1,250.00`, `+49 176 1234567`, `24 December 2026`) were meant to pass.

## What broke it

All tests were green, and taking out any rule made one fail. An independent review then found thirteen kinds of ordinary fields on which
a run that was right before now stopped, went on in circles or cost twice the calls, each 3 of 3 times:

- **Shown shorter or elsewhere:** `24.12.2026` as `24.12.26`, `2027` as `27`, a dial code that moves into a flag beside the field, cents in a
  box of their own, a code spread over six boxes.
- **Empty by design:** searchable lists and tag fields that show the choice next to the box, a search field of an app, a
  select used as a menu.
- **Changed for a reason:** an amount with the fee added, an option whose text holds a price that moves with other choices, one field
  that serves two tabs, a quantity whose "Add to cart" is a link.

One such field cost one more plan. Two of them in one form ended the run, because the same button had been refused twice.

It also missed what it was built for when the field changed only as the button was pressed, when it wrote `12,50` for 1250 or
when it was drawn anew.

**Why no patch:** whether `27` is what was meant by 2027 is a question of meaning. Each exception for one kind of field left the next
one, the same path as in 018.

## If it is tried again

Tell, do not hold back: note what the field shows in the history entry of the step that typed into it (`filled "Bags" with "12", it shows
10`), and let those judge who read the steps anyway: Haiku at the next plan and Jev at the check of the parts. That can stop no
run. Whether they notice has to be tried with the real models first, about 20 made-up cases, $0.002.
