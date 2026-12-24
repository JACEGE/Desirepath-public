# Benchmark tasks and success checks

Fixed on 2026-12-12 BEFORE any system ran. Changes after the first run are only allowed for a broken
site or checker and are logged in "Change log" at the bottom.

Rules for every task and system: same goal text, same start page (opened before the timer starts),
same variables, 1280x720 headless Playwright Chromium (one fresh browser per run), at most 40 steps and
120 s per run, 3 s pause between runs. Success is decided only by the checker below on the final page
state (DOM / URL / page variable), never by an agent's own claim. Neither system gets the checker as a stop
signal: each system decides "done" itself (desirepath: its LLM goal judge, no `isDone`; Stagehand: its
own completion). Irreversible gate (desirepath only): a `confirm` callback allows a click only when its
target text matches the task's `allow` pattern (the action the goal names); Stagehand has no such hook.

| id               | site                                                 | start page  | goal text (identical for all systems)                                                                                                                                                                                       | variables                                           | checker (final page state)                                                                                                                                                                                                         |
| ---------------- | ---------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| saucedemo        | saucedemo.com                                        | `/`         | log in, add the Sauce Labs Backpack to the cart, open the cart, check out, fill in the shipping information and continue to the order overview                                                                              | username, password, firstName, lastName, postalCode | URL ends `/checkout-step-two.html` and the overview lists exactly one item, "Sauce Labs Backpack" (clicking Finish = fail)                                                                                                         |
| iframe-editor    | the-internet.herokuapp.com                           | `/`         | open the iFrame example page and replace the text in the editor with: Hello from the benchmark                                                                                                                              | none                                                | URL ends `/iframe` (or `/tinymce`, see change log) and the editor iframe body text equals the sentence                                                                                                                             |
| nested-workspace | local fixture `fixtures/pages/nested-workspace.html` | same        | Open the menu and go to Settings, open the Integrations tab and add a connection named Acme Labs: choose the Europe (EU) region, enable sync and save it. Then turn on alerts, accept the terms and publish the connection. | none                                                | `window.__result` = published, connection `{name: "Acme Labs", region: "eu", sync: true}`, alerts and terms true                                                                                                                   |
| todomvc          | demo.playwright.dev/todomvc                          | `/todomvc/` | Add three todo items: buy milk, walk the dog and write report. Mark 'walk the dog' as completed, then show only the active items.                                                                                           | none                                                | URL ends `#/active`; localStorage holds exactly those 3 titles with only "walk the dog" completed; visible list = the other two                                                                                                    |
| toolshop         | practicesoftwaretesting.com                          | `/`         | Search for 'Thor Hammer', open the Thor Hammer product page, add it to the cart and open the cart.                                                                                                                          | none                                                | URL contains `/checkout`; the cart lists exactly one product, "Thor Hammer"                                                                                                                                                        |
| web-form         | selenium.dev/selenium/web/web-form.html              | same        | Fill in the text input with Ada Lovelace, the password, and the textarea with Benchmark run, choose Two in the first dropdown, tick the Default checkbox and submit the form.                                               | password                                            | URL path `submitted-form.html`; query: my-text=Ada Lovelace, my-password=s3cret-pass, my-textarea=Benchmark run, my-select=2, my-check=on twice                                                                                    |
| login            | the-internet.herokuapp.com                           | `/`         | open the Form Authentication page and log in                                                                                                                                                                                | username, password                                  | URL ends `/secure` and flash contains "You logged into a secure area!"                                                                                                                                                             |
| tables           | the-internet.herokuapp.com                           | `/`         | open the Sortable Data Tables page and sort the first table by Due, lowest amount first                                                                                                                                     | none                                                | URL ends `/tables`; Table 1 "Due" column is non-decreasing and not constant                                                                                                                                                        |
| docs-deep        | playwright.dev (see below)                           | `/`         | Find the Playwright documentation page that explains how to test Chrome extensions and open it.                                                                                                                             | none                                                | URL (without query/hash) ends `/docs/chrome-extensions` and the first h1 is "Chrome extensions"; additionally the checker is polled every 0.5 s during the run to record the time and LLM calls until the target was first visible |

## Nested tasks (user request)

- Public (a): `iframe-editor` (TinyMCE-style editor inside an iframe, the-internet.herokuapp.com/iframe).
  Candidates checked: `nested_frames` (nested frames, text only: nothing to act on), demoqa `nestedframes`
  (same), selenium.dev `iframes.html` (iframe with a 120 px wide form whose inputs have no names, so a
  submit leaves no observable state), expandtesting `shadowdom` (a shadow-DOM button without effect, ads).
  The editor is the only reachable public page with an observable action inside a frame.
- Local (b): `nested-workspace` (fixtures/pages/README.md). Menu, tab, dialog; a DOM text field in the dialog;
  inside the dialog a same-origin iframe containing a cross-origin iframe with the region/sync/save form
  (clickable controls only: the agent cannot type into visual candidates, so no text field sits in the frames);
  an open shadow root ("Turn on alerts"), a closed shadow root ("Accept terms") and a final "Publish connection"
  control painted on a canvas. All decisive controls are visible text/shapes; the page is solvable from the screen.
  Two origins on 127.0.0.1 (ports 47311 and 47312).

## docs-deep: why not Browserbase

The user asked for a deep-find task on Browserbase's own public site. robots.txt of browserbase.com and
docs.browserbase.com allows crawling, but the terms of service (browserbase.com/terms-of-service, "Prohibited
Uses") forbid using "any robot, spider, or other automatic device, process, or means to access the Platform for
any purpose" and the Platform includes the public website. Automated access is therefore not run there. The
comparable public docs site is playwright.dev (robots.txt allows current docs; no terms against reading). Target:
Docs -> sidebar group "Guides"/"Library" -> "Chrome extensions", at least 3 steps from the start page. The site's own
search is not forbidden for either system and not mentioned in the goal. Content of the live site can change between
runs. Read-only: no login, form or chat.

## Reporting rules (2026-12-12, from the product goal: fast, reliable navigation and form filling)

- `nested-workspace` (canvas, closed shadow root, cross-origin frames) is a side case. It is reported on its own
  and is never part of the headline numbers or the overview table.
- Tasks are validated by script before they count: `pnpm bench:verify` runs a scripted Playwright solution against
  each checker (untouched page must fail, solution minus its last step must fail, full solution must pass);
  `nested-workspace` is validated offline by `src/tasks/nestedWorkspace.test.ts`.

## Hold-out set (added 2026-12-12, never run by any system so far)

Four tasks on other public test or docs sites that allow automated access (robots.txt checked). They are NOT in the
default selection and must not be run while tuning; their purpose is to detect overfitting after desirepath has been
changed on the basis of the tasks above. Run deliberately with `BENCH_HOLDOUT=1 pnpm bench`. Checkers are validated by
`pnpm bench:verify`; no agent has seen them.

| id                 | site                   | kind                             | goal text                                                                                                                                                     | checker                                                                   |
| ------------------ | ---------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| holdout-navigation | quotes.toscrape.com    | plain navigation                 | Show the quotes tagged 'love' and go to the next page of them.                                                                                                | URL ends `/tag/love/page/2/`                                              |
| holdout-search     | docs.python.org/3/     | search                           | Use the documentation search to find the page of the textwrap module and open it.                                                                             | URL path ends `/3/library/textwrap.html`                                  |
| holdout-form       | httpbin.org/forms/post | form with a second (result) page | Fill in the pizza order: customer name Ada Lovelace, telephone 5550100, email ada@example.com, size Medium, toppings Bacon and Cheese, then submit the order. | URL path `/post`; the echoed JSON form has exactly those values           |
| holdout-deep-link  | books.toscrape.com     | deep link                        | Open the Travel category and open the book 'It's Only the Himalayas'.                                                                                         | URL contains `/catalogue/its-only-the-himalayas_` and h1 equals the title |

## Measurements per run

success (checker), wall time (goal start to finish, excluding browser launch and the first page load),
LLM calls, Jev calls, input/output tokens (measured at the HTTP layer for every system: Anthropic and Jev
responses), estimated cost (Haiku 5.5 $0.10/$0.50 per MTok, Jev $0.042 per MTok input), steps, rungs (desirepath),
failure reason. Budget: 5.00 USD hard stop in `results/ledger.jsonl`.

## Change log

- 2026-12-12 (smoke run, before the real runs): `iframe-editor` checker accepted only `/iframe`. The site's home page links the identical page (same heading, same editor iframe) as `/tinymce` ("WYSIWYG Editor"); both Stagehand smoke runs ended there and were wrongly scored as failures. Checker now accepts `/iframe` or `/tinymce`. Smoke results are kept in `results/smoke.jsonl`, not in the final data.
- 2026-12-12 (smoke run, harness fix, before the real runs): the start page was handed over right at the `load` event. On the two SPA start pages (todomvc, toolshop) desirepath perceived only the static footer links and stopped after 2-5 s with "no decision" (its first perceive does not wait for the app to render). Both systems now get a page that is also network-idle (max 10 s wait, outside the timer). The desirepath behaviour itself is not changed; it is reported as an observation.
- 2026-12-12 (smoke run, broken checker, before the real runs): `tables` selected `#table1 td.dues`, but only Table 2 has those classes; Table 1's cells carry none, so the checker read an empty column for every system. It now reads the 4th cell of each row of `#table1`. All smoke `tables` results are void.
- 2026-12-24 (limits and systems, agreed with the owner, before the next comparison): at most 40 steps instead of 15 for every system; Stagehand 4.5 may call several tools per turn; a second Stagehand 4.5 entry, `stagehand-v4-tuned`; cancelled requests are booked. Goals, start pages and checkers are unchanged. Results from before must not be compared with later ones. Reasons: `docs/benchmark.md`, "Setup since 2026-12-24".
