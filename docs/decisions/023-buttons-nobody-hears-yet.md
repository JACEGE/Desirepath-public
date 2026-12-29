# 023 - A button is pressed once somebody listens to it

Status: accepted (2026-12-29). The same wait as in 016, now also for buttons outside of forms.

## Problem

Many pages show their buttons before a script gives them their meaning: finished HTML that a framework takes over, islands that load
their code when the browser is idle, scripts added after `load`. A click in that moment does nothing. A run saw "no visible change",
blocked the button and was lost, and a repeat waited 2 s and then asked Haiku for everything.

The first step of a plan was safe by accident, because Haiku thinks for 0.75 s before it. Steps planned ahead for the next page and
the steps of a repeat were not: they follow as soon as the page is whole.

## Rule (`agent/src/awaitTaken.ts`)

Before a click on something that does nothing without a script, on a page that was loaded less than 0.8 s ago, the run asks whether
anybody listens: at the element, at what is around it up to the document, or by the mark a framework leaves on it. If nobody does,
it looks again every 50 ms and presses as soon as somebody does, at the latest when the page is 0.8 s old. It presses once.

Links with an address, boxes to tick, lists, everything in a form that sends it, and whatever else the browser handles by itself is not
held up. Neither is a page that has been open for longer.

## Tried first: pressing a second time

When a click had changed, sent and stored nothing, it was done once more after a second. A review and an old test broke it on the same
day: a booking that is sent 0.4 s after the click went out twice, and a switch that shows no sign was switched on and off again.
"Nothing happened" cannot be seen from outside. "Nobody listens" can.

## Costs

1 to 2 ms per click on a young page. A button nobody ever listens to costs up to 0.8 s, once per page. 1.5 s was tried and made runs over dead ends five times as long.

## Not covered

A page that only listens at the window is held up until it is 0.8 s old, because Playwright listens there, too. A counter that listens
at the document hides that the button itself is still deaf. Forms without a secret go out as before. Buttons in frames are not waited for.
