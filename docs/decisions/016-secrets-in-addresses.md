# 016 - A typed secret does not go into an address

Status: accepted (2026-12-24).

## Problem

Many sign-in forms have neither an address nor a method of their own: the script of the page takes them. Until that script
is there, the browser sends such a form by itself, as an address: `/signin?user=ada&password=...`. The agent is fast enough
to press the button before that. With a script 0.3 s later than the page, 10 of 10 runs of D7 wrote the password into the
address and to the server, and nobody was signed in (local page, scripted planner). Stagehand 4.5 does the same.

## Decision

**Take it out on the way** (`SecretAddresses.ts`). Secret is what is typed into a password field or a field marked as current
password, card number or card code. From then on every request for a document stops for a moment inside the browser. If a field of
its address holds what was typed, the browser is sent on to the same address with that field empty. The server, the address bar,
the history and the referrer of later requests never see it. Everything else goes its way as before: nothing is blocked, nothing is
pressed twice, and nothing is left on the page. It does not matter who sends the form: the browser, `form.submit()`, a script a
moment later, a frame, a shadow root, or an address the page writes itself. After the run it is switched off.

A secret of fewer than 6 characters only counts under the name of its field: a card code 123 does not touch `?page=123`.

**Wait before pressing** (`awaitTakenForm.ts`). With the password taken out nobody is signed in either. So a click on the button
that sends such a form, or Enter in it, waits until the page has taken the form: somebody listens to the button, the form or what
is around it, or a script has marked one of them as its own, as React does once it runs a page. That somebody listens at the
whole document says nothing: counters and trackers do, too. It takes 1.5 s at most, and a third of the step's time at most. Then
the button is pressed, once. Script lines and forms in frames do not wait.

## Measured (local pages)

| Script of the sign-in form | before                         | now                                 |
| -------------------------- | ------------------------------ | ----------------------------------- |
| with the page              | signed in                      | signed in                           |
| 0.3 s and 0.6 s later      | password in the address, 10/10 | signed in, 10/10                    |
| never                      | password in the address        | not signed in, the address is clean |

Nothing costs more until a secret is typed. Typing it takes 2 to 3 ms longer, pressing the button 1 to 2 ms, and every new
document after that 1.3 ms. With real React 18 running the
whole document, as Next.js does, a click takes 0.12 s when it is ready and 0.55 s when it comes 0.5 s later.

**What two earlier versions got wrong.** Both worked inside the page. One pressed again until the page took the form, one held the
form back when nobody took it. Two reviews showed an order placed twice, the wrong plan chosen, harmless forms blocked and a button
pressed after the step had been stopped, and ways to send a form that they could not see. The cause was always the same: inside the
page one has to guess what it is about to do. All these cases are tests now.

## Trade-offs

- A page that only listens at the document or the window, and leaves no mark on the form, costs 1.5 s per press.
- A site that really wants the password in its address (some old devices do) cannot be signed in to.
- A late script may empty the fields (React does when it takes over a page). Then the page asks for them again.
- **Not covered:** other browsers than Chromium; a form that opens its answer in a new tab; a frame of another site that the
  browser runs in a process of its own; a service worker that answers for the
  page; a password shown as text or a card number in a field without any mark; what a page sends by itself with `fetch`.
- One-time codes are left out on purpose: they are used up within minutes, and their mark is a common trick against autofill on
  search fields.
- A form without a secret whose script is late is still sent too early: what was typed is lost, and it may go into the address.
  Waiting until a control is usable is step B1 in `docs/combination.md`.
