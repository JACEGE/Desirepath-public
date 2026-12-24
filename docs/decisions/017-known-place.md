# 017 - A step is repeated only on the item it was learned on

Status: accepted (2026-12-24). Closes the gap named in 005 and extends the replay section of 011. The database stays as it
is: old edges are read as before.

## Problem

Of 13 repeats in a small shop, 12 of them after a change, 9 put the wrong item into the cart, and 5 of these said they were
done.

1. One of several equal buttons was stored by its position. With a new item on top of the list, "the first Add to cart"
   is another item.
2. A page is recognised by its controls, without their numbers and without its text or address. All product pages of a
   shop are one state. Started on another product, or led there by the way or the address another goal had stored, the
   repeat pressed the button of the wrong product.
3. A button that is alone when it is learned looks the same in any row: "Approve" for Ben became "Approve" for Carla.

## Decisions

**The row** (`perception/src/rowFragment.ts`). Buttons in a row and all controls whose role and name repeat, links and
unnamed icons included, are perceived with the text of their row without themselves, and with their place among equal ones
in it. A row is the next list item, table row or article that says anything else. Equal controls without one get their card:
the largest box up to 1000 characters that holds no other of them, at most the part of the page it stands in (menu,
header, footer). Rows of one page that read the same get the heading above them.

**What is stored** (`agent/src/knownPlace.ts`). Two short hashes of that text, one as it reads and one with every number
masked, never the text. Values of variables are masked before. A hash that fits two equal controls of the page is left
out: it does not tell which one was meant.

**Finding it again** (`findKnown` in `agent/src/replayTarget.ts`), among live controls of the same role and name:

| live controls                                               | the step                      |
| ----------------------------------------------------------- | ----------------------------- |
| exactly one whose row reads the same                        | is done                       |
| none, but exactly one that differs only in numbers          | is in doubt                   |
| anything else, also several equal ones for an old edge      | is handed over to the planner |
| a single one, and no row when it was learned and none today | is done, as before            |

**The page.** A step with a side effect keeps a hash of the path of its page: numbers included, variables masked, with the
route of a single-page app (`#/item/12`), without the query. The first such step of a repeat is compared with the open page;
another path leaves it in doubt. Later steps are not compared, as the paths of a checkout carry tokens.

**Doubt** (`agent/src/steps/doubtfulStep.ts`). The step checker of 013 is asked once about this one step, with the row as it
reads now. Without an objection the step is done. An objection, an error or no checker hands over before anything is
clicked.

**Identity.** Row and path are part of the key of an action. Two goals on one page template no longer share an edge and
overwrite each other. The key of an action without them is what it was.

## Measured (2026-12-24, local pages, scripted models)

| Cases                                                               | n   | wrong before | wrong now | right without a model now |
| ------------------------------------------------------------------- | --- | ------------ | --------- | ------------------------- |
| a shop, 12 of 13 times after a change (`Agent.changedShop.test.ts`) | 13  | 9            | 0         | 4, the others hand over   |
| repeats of three goals on product pages that look alike             | 24  | 15           | 0         | 8, a planner did the rest |
| the learned row is gone or another account is open                  | 6   | 4            | 0         | none to be had            |
| nothing changed, or only text, numbers or the order around the row  | 5   | 1            | 0         | 5                         |

Before, all 15 wrong repeats of the second line said they were done.

Looking at a small form takes 5.1 ms instead of 4.6. On long lists every repeated control costs about 0.05 ms: 600 controls
124 to 158 ms, 1000 controls 222 to 264 ms, an article of 14,000 elements with 600 repeated links 135 to 181 ms.

## Trade-offs

The largest cost: goals on pages that look alike lead each other astray, as the first steps of a route may be replaced by
another goal's way to the same state. The repeat now notices that it is on the other product's page, but it hands over: 16
of the 24 above.

What also hands over now and was right before:

- A row whose words changed by themselves: "In stock" to "Only a few left", "yesterday" to "2 days ago".
- A price or count in the row that changed, or a first change on a page whose address is new at every visit, when nobody can
  be asked. With Jev either costs one question, about 0.2 s, in every repeat.
- Routes of older databases with a repeated control or a button in a row, once.
- A picture link beside a title link of the same name, in a card without list markup, when the picture was learned.
- A row whose text comes later than its button on the very first page of a repeat, which gets one look.
- A clickable element without a role that stands at the same place under another name.

When the row is gone after a step, up to 2 s pass before the planner is asked, as for any missing control: its text may
still come.

What still goes wrong, each tried on a page of its own:

- The open account or customer is only named in the text of the page, or first shows on a later page of the route: nothing
  the next step needs has changed.
- Items told apart only by the query of the address (`/item?id=12`).
- A link or button that is the only one of its kind and has the number in its name: "Invoice 11" is taken for "Invoice 12",
  as a counter in a name ("Cart (1)") has to be.
- The same words in a row under another heading, when only one such row is on the page: a draft that was published since.

And the checker can be wrong about a row whose numbers changed. How often the real Jev is was not measured.

The hashes keep texts out of the file. They do not hide them from someone who can guess the text.
