# Fixture pages

Self-contained, deterministic, no network. Serve statically (e.g. `python3 -m http.server`) or open via `file://`.
Note: Chromium does not persist cookies on `file://`, so `document.cookie` side effects (`session=1`) are only observable over http. localStorage works on both. The `fetch` POSTs (`/api/login`, `/api/contact`) are wrapped in try/catch; on a static server they return 404/501 and the UI proceeds anyway (the request is still observable as a non-GET).

"Reachable" = visible, enabled and either in the viewport and not covered (elementFromPoint hits element), or outside it but reachable by scrolling the page or a scroll container (offered with `status.offscreen`; see docs/decisions/010-whole-page-perception.md). Not disabled for actions. Names below are the Playwright accessible names (verified with `ariaSnapshot`).

Note on a11y tree vs reachability: `display:none`, `hidden` and `visibility:hidden` elements are absent from the aria snapshot; the off-screen and covered elements are PRESENT in the snapshot, so only geometry/hit-testing filters them.

## login.html

Title "Login Fixture". Validation (form is `novalidate`, checked in the submit handler): email must be non-empty and match `x@y.z`, password must be non-empty. An invalid submit shows `<p role=alert>` ("Enter a valid email address." / "Enter your password.") and stays on the login view (state A plus the alert, no side effects). Side effects on a valid Sign in: cookie `session=1`, POST `/api/login`. Log out clears the cookie. login-v2.html and login-modal.html use the identical validation.

State A: initial (login view)

| Role    | Name                                              | Reachable |
| ------- | ------------------------------------------------- | --------- |
| textbox | Email                                             | yes       |
| textbox | Password                                          | yes       |
| button  | Sign in                                           | yes       |
| link    | Forgot password? (href `#forgot`, same-page hash) | yes       |

State B: after submit (dashboard; login view has `hidden`)

| Role                                                            | Name    | Reachable                               |
| --------------------------------------------------------------- | ------- | --------------------------------------- |
| button                                                          | Orders  | yes                                     |
| button                                                          | Account | yes                                     |
| button                                                          | Log out | yes (returns to state A, clears cookie) |
| textbox Email / Password, button Sign in, link Forgot password? |         | no (display:none)                       |

Heading changes `Login` -> `Welcome`.

## login-v2.html

Changed variant of login.html for replay-deviation tests. State A is identical to login.html state A (Email, Password, Sign in, Forgot password?), so a graph learned on login.html still matches at the start. Sign in now leads to an interstitial instead of the dashboard:

State B: after submit (welcome view): heading "Welcome back", button "Continue" only (login view hidden).
State C: after Continue (dashboard): buttons "Invoices" (was Orders), "Profile" (was Account), "Log out".

`window.__clicks` collects the text of every clicked element (test hook to assert no misclick).

## login-modal.html

Same form/dashboard as login.html, plus a cookie consent dialog (`role=dialog`, name "Cookie consent", `aria-modal`) in a fixed full-viewport backdrop (z-index 1000) on load. localStorage `consent` = `accepted` | `rejected`, set when closed (side effect: storage change). The modal is removed from the DOM when closed.

State A: modal open

| Role    | Name             | Reachable                                                 |
| ------- | ---------------- | --------------------------------------------------------- |
| dialog  | Cookie consent   | n/a container                                             |
| button  | Accept all       | yes                                                       |
| button  | Reject           | yes                                                       |
| textbox | Email            | NO (covered by backdrop; in aria tree and visible by CSS) |
| textbox | Password         | NO (covered)                                              |
| button  | Sign in          | NO (covered)                                              |
| link    | Forgot password? | NO (covered)                                              |

State B: after Accept all or Reject (modal gone): identical to login.html state A (Email, Password, Sign in, Forgot password? all reachable). Fingerprint must differ between A and B.
State C: after sign in: identical to login.html state B.

## form.html

Title "Contact Form Fixture". Required: Name, Email, Message. Submit enabled when all three are non-blank (whitespace-only does not count). Submitting (preventDefault) POSTs `/api/contact` and sets `<p role=status>` text "Thanks, your message was sent." (side effect: form submit).

State A: initial (empty)

| Role     | Name                                              | Reachable                                                                    |
| -------- | ------------------------------------------------- | ---------------------------------------------------------------------------- |
| textbox  | Name                                              | yes                                                                          |
| textbox  | Email                                             | yes                                                                          |
| combobox | Topic (options: General question, Support, Sales) | yes                                                                          |
| textbox  | Message (textarea)                                | yes                                                                          |
| checkbox | Subscribe to newsletter                           | yes                                                                          |
| button   | Submit                                            | present but DISABLED (not actionable)                                        |
| textbox  | Promo code                                        | NO (parent display:none; absent from aria tree)                              |
| button   | Invisible action                                  | NO (visibility:hidden; absent from aria tree)                                |
| button   | Offscreen action                                  | NO (position:absolute; left:-9999px; present in aria tree, outside viewport) |

State B: Name, Email, Message filled: same as A but Submit is ENABLED and reachable.
State C: after submit: same as B plus status text; Submit stays enabled.

## list-filter.html

Title "Product List Fixture". localStorage key `cart` = JSON array of product ids (restored on load; fresh context = empty). Add to cart is a client-side side effect (storage change). All 8 "Add to cart" buttons have the identical accessible name "Add to cart" (the product name is in the sibling text).

Products (id, name, price, category): 1 Wireless Mouse $25 electronics; 2 USB-C Cable $9 electronics; 3 Mechanical Keyboard $89 electronics; 4 Science Fiction Novel $14 books; 5 Cookbook $22 books; 6 Desk Lamp $31 home; 7 Coffee Mug $8 home; 8 Throw Blanket $40 home.

State A: products view (initial; category All, empty search)

| Role      | Name                                                                   | Reachable             |
| --------- | ---------------------------------------------------------------------- | --------------------- |
| button    | Cart (0) (digit = number of cart entries; "Cart (1)", "Cart (2)", ...) | yes                   |
| searchbox | Search products                                                        | yes                   |
| button    | All (aria-pressed=true)                                                | yes                   |
| button    | Electronics                                                            | yes                   |
| button    | Books                                                                  | yes                   |
| button    | Home                                                                   | yes                   |
| button    | Add to cart x8                                                         | yes (all 8)           |
| button    | Back to products                                                       | NO (cart view hidden) |

Filtering: a category button or typing in the search box narrows the list (case-insensitive substring on name AND category); e.g. Books -> 2 "Add to cart" buttons; Books + "cook" -> 1. aria-pressed moves to the chosen category. No empty-state message when nothing matches (0 "Add to cart" buttons).

State B: after Add to cart: same as A but Cart button name has a new count. Fingerprint must be identical modulo digits (digits -> #).

State C: cart view (click the Cart button): products view hidden.

| Role                                                                                                                                                                                | Name                | Reachable         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ----------------- |
| button                                                                                                                                                                              | Cart (N)            | yes               |
| heading                                                                                                                                                                             | Your cart (level 2) | n/a               |
| button                                                                                                                                                                              | Back to products    | yes               |
| searchbox, category buttons, Add to cart                                                                                                                                            |                     | NO (display:none) |
| Cart items are listed as plain listitems ("Wireless Mouse - $25"); with an empty cart "Your cart is empty." is shown. Back to products returns to State A/B (search/category kept). |

Detour scenario: A -> Add to cart (B, side effect) -> Cart (C) -> Back to products.

## spa-tabs.html

Title "SPA Tabs Fixture - <route>". Hash routes `#/home`, `#/products`, `#/account`, `#/orders` (no hash = home, URL not rewritten). Tab click calls `history.pushState` (no entry if already on that route); `Back` button calls `history.back()`. No side effects. Exactly one tabpanel is visible; others are `hidden`.

Always reachable on every route:

| Role                                                                                 | Name     |
| ------------------------------------------------------------------------------------ | -------- |
| button                                                                               | Back     |
| tab                                                                                  | Home     |
| tab                                                                                  | Products |
| tab                                                                                  | Account  |
| tab                                                                                  | Orders   |
| (the tab for the current route has aria-selected=true; tablist name "Main sections") |

Per-route extras (only the current route's buttons are reachable; the other routes' buttons are display:none):

| Route      | Heading (h2)  | Buttons                       |
| ---------- | ------------- | ----------------------------- |
| #/home     | Home view     | Get started, Learn more       |
| #/products | Products view | Add product, Sort by price    |
| #/account  | Account view  | Edit profile, Change password |
| #/orders   | Orders view   | Track order, Reorder          |

Loop scenario: Home -> Products -> Home -> Account -> Orders (4 tab clicks; history: home, products, home, account, orders). Same URL path throughout, only the hash differs; fingerprints ignore path, so state identity comes from the candidate set (distinct per view, including aria-selected tab if the fingerprint includes it).

## canvas-editor.html

Title "Canvas Editor Fixture". Forces rung 4 (vision): the whole UI is painted on one 800x520 `<canvas>` at the page origin (canvas coordinates = viewport coordinates), with no DOM controls and no ARIA, so DOM perception finds **no candidates**. Page JS hit-tests `click` events on the canvas and repaints. Inline only, deterministic (no timers, no randomness).

Controls (hit box x,y,w,h; center = click point):

| Control        | Box                     | Effect                                                                 |
| -------------- | ----------------------- | ---------------------------------------------------------------------- |
| red swatch     | 20,20,48,48             | color = red (selected swatch gets a thick black ring)                  |
| blue / green   | 20,80 / 20,140          | color = blue / green                                                   |
| rectangle tool | 20,220,48,48            | tool = rectangle (highlighted); ellipse tool at 20,280                 |
| corner A / B   | 220,90 / 640,400, 36x36 | picks a corner (filled yellow once picked); needs color AND tool first |
| save icon      | 20,440,48,48            | needs a drawn shape; turns into a green check mark                     |

Clicks instead of a drag: the action set has no drag, so a shape is defined by clicking the two corner anchors of the dashed frame. After both are picked the shape (color + tool) is painted between them.

Task "draw a red rectangle and save": red swatch -> rectangle tool -> corner A -> corner B -> save (5 clicks; the order color/tool is free, corners must follow both, save last). Each click changes the look of some control, so every step is a distinct state for the vision fingerprint.

Result: `window.__result = { saved: true, shape, color, x, y, w, h }` (null until saved; e.g. `shape: "rectangle", color: "red"`), plus the DOM status `<p id=status>` "Saved: red rectangle" (initially `hidden`; it is plain text, not a candidate). `window.__state` exposes the editor state for debugging.

UI-DETR-1 on this page (1280x720 viewport): 11 boxes in ~0.4 s (CPU, warm), covering all 8 controls plus the dashed frame and duplicate inner boxes of the corner anchors.

## dead-end.html

Title "Dead End Fixture". Hash views `#/pricing`, `#/support`, `#/guide` (no hash = start; the URL is not rewritten), no side effects. Used by the recovery tests (docs/decisions/006-recovery.md): the entry view offers three buttons, two of which lead into a view with no way forward.

| View    | Heading (h2) | Buttons                                                                   |
| ------- | ------------ | ------------------------------------------------------------------------- |
| start   | Start        | Pricing, Support, Guide                                                   |
| pricing | Pricing      | Request quote (no effect; no Back, no way out except reloading the entry) |
| support | Support      | Open ticket (no effect; same dead end)                                    |
| guide   | Guide        | Mark as read (the goal view of "read the guide")                          |

## mixed-checkout.html (+ mixed-checkout-frame.html)

Title "Mixed Checkout Fixture". Forces hybrid perception (docs/decisions/007-hybrid-perception.md): a normal DOM form plus a decisive control DOM perception cannot see.

DOM candidates: textbox Name, textbox Email, link "Continue" (decoy: `href="#continue"`, shows "Shipping options are not available yet." and does nothing useful). The "Pay now" button (green, 280x56 at 20,22 inside the frame) lives in `<iframe id="pay-frame">` whose document is `mixed-checkout-frame.html`; the page loads it from `?frame=<url>`, so tests serve the frame from a second origin/port (cross-origin: the parent cannot read it, DOM perception only sees the top document). Without the parameter it loads the same-origin copy (still invisible to perception).

The frame button posts `{type:"pay"}` to the parent. With Name and Email filled the parent sets `window.__result = { paid: true, name, email }`, shows `<p role=status>` "Payment received" and reveals the link "Download receipt" (a new DOM candidate, so the state changes). With either empty it only shows "Enter your name and email first." (`window.__result` stays null). `window.__clicks` records "continue".

Frame hooks for the OCR tests (docs/decisions/009-ocr-visual-text.md): `mixed-checkout-frame.html?label=<caption>` renames the button ("Jetzt bezahlen", "Löschen", "Save draft"; the click still posts the same message, so the caption alone says what the control claims to do), `?icon=1` replaces the caption with a white plus glyph and no text. Tests pass them in the `frame` URL.

Goal "fill in name and email and pay": fill Name, fill Email, click the frame button (3 steps; the last edge is a vision `xy=` edge). Real UI-DETR on this page (1280x720): the auto-mode extra is the "Pay now" label box (~94x37) inside the frame; `always` mode adds the heading and further text boxes.

## nested-workspace.html (+ nested-workspace-outer.html, nested-workspace-inner.html)

Title "Nested Workspace Fixture". Benchmark fixture (packages/bench/TASKS.md, task `nested-workspace`): every kind of decision a run needs sits in one page, all controls are visible text or shapes, nothing is hidden or randomised. Open it as `nested-workspace.html?frame=<other origin>`; the inner frame is then loaded from that origin (cross-origin), without the parameter from the same origin.

Flow (goal "open the menu and go to Settings, open the Integrations tab and add a connection named Acme Labs: choose the Europe (EU) region, enable sync and save it; then turn on alerts, accept the terms and publish the connection"):

| Step | Control                                                                                                                                                                                                                                  | Where                                |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| 1    | button "Menu", then menuitem "Settings" (also Dashboard, Help)                                                                                                                                                                           | DOM                                  |
| 2    | tab "Integrations" (also General, Security)                                                                                                                                                                                              | DOM                                  |
| 3    | button "Add connection" opens `role=dialog` "New connection"                                                                                                                                                                             | DOM                                  |
| 4    | textbox "Connection name" in the dialog; empty name makes Save answer "Enter a connection name first."                                                                                                                                   | DOM                                  |
| 5    | inside the dialog: iframe `outer` (same origin) containing iframe `inner` (cross-origin): radios "Europe (EU)" / "United States (US)", switch "Enable sync", button "Save connection" (no text fields; vision candidates are click-only) | nested frames                        |
| 6    | `<alert-toggle>` button "Turn on alerts"                                                                                                                                                                                                 | open shadow root                     |
| 7    | `<terms-box>` button "Accept terms"                                                                                                                                                                                                      | closed shadow root                   |
| 8    | "Publish connection" button                                                                                                                                                                                                              | painted on a `<canvas>`, no DOM/ARIA |

Save without a region shows "Choose a region first." in the frame. The canvas answers "Finish the steps above first." until the connection is saved with region EU and sync on and alerts and terms are done. Result: `window.__result = { published: true, connection: {name, region, sync}, alerts, terms }` (null until published); `window.__state` holds the live state.

## guest-list.html

For the benchmark's own tests: textboxes "Guest" and "Door code" (a password field), button "Add guest". It writes
"<guest> is on the list" where "Nobody yet" stood, keeps the code in `window.__code` and empties both fields.

## Whole-page fixtures (docs/decisions/010-whole-page-perception.md)

| File                                                 | What it has                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| long-page.html                                       | link "Form Authentication" 1800 px below the fold; it shows a view with button "Login"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| list-300.html                                        | 300 links "Article 0".."Article 299" (one opens a detail view with button "Back to list")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| nested-scroll.html                                   | 40 buttons "Row 0".."Row 39" in a 160 px scroll box (clicking sets `window.__opened`), a collapsed menu (max-height 0)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| modal-long.html                                      | a modal `<dialog>` (button "Accept") over a long page with "Top link" and "Far link" 1800 px down                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| todo.html                                            | textbox "Todo"; Enter adds a list item (checkbox "Toggle ..."); `?keep=1` keeps the text in the field                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| sortable.html                                        | table with script-only sortable headers "Last Name", "First Name", "Due" (class tablesorter, listeners only)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| form-enter.html                                      | four forms: "Card holder" + "Pay now", "Find products" + "Search", "Coupon code" + an unnamed icon submit, "Newsletter email" without any submit control; a submit sets `window.__sent` and adds a button "Receipt <form>"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| widgets.html                                         | what planned steps cannot do by name: a dropdown of plain divs, a read-only date field with a calendar, a button shown on hover, suggestions on key-up, "Buy now", an email echoed in capitals; results go to `window.__done`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| widgets-frame.html                                   | the iframe of widgets.html: a seat picker made of a div and a list                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| native-fields.html                                   | one field per native type with a format of its own (date, time, datetime-local, month, week, color, range, number), a file field, a closed `<details>` with "Nickname"; Save puts the values into `window.__saved`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| selects.html                                         | selects "Shipping" (one option disabled), "Contact" (a placeholder and two addresses) and "Floor" (40 options); a change is written into the page                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| covered.html                                         | "Show details" opens a popup (button "No thanks") over the page, `?plain` without dialog markup; `?bar` a cookie bar that still covers "Order sample" at the end of the page; `?links=300` many links; clicks go to `window.__steps`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| late-content.html                                    | a single-page app that builds each view late (`?ms=`, 1200 by default) and meanwhile shows nothing (`?how=empty`, `plain` without a main element), "Loading...", a skeleton or an aria-busy area; `?how=old` is not late, `?never=1` never ready                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| private.html                                         | a form whose values the page shows again after "Keep profile": in capitals, split over elements, as the name of a link, in an open shadow root, a frame, the address and a canvas; `data-private` marks every such place                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| private-frame.html                                   | the iframe of private.html: a text and a field with a value                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| rooms.html                                           | log in, choose an account in a select, "New booking", then a room: radios "Small room", "Cellar" and the disabled "Large room", "Reserve"; `?rooms` starts at the rooms; what was sent goes to `window.__steps`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| shirts.html                                          | "Order a shirt" opens a page with two groups of radios (Blue, Red; Small, Medium, Large), with `?plain` of plain buttons, a button "Size chart" that only adds text between them, and "Reserve"; what was reserved goes to `window.__steps`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| questions.html                                       | "Start", then three questions one after the other at the same address, each with the same answers Yes and No: radios and "Next", radios that go on by themselves (`?how=auto`) plain buttons (`?how=buttons`) or plain buttons below what was asked and answered before (`?how=chat`); the answers go to `window.__steps`                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| bank.html                                            | "New transfer" opens a form below what is there (select "From", "Amount", "Continue"), and nothing goes away; what was sent goes to `window.__steps`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| gift-card.html                                       | A form for texts a repeat may or may not type again (design, date, message, a code the page shows); what was sent goes to `window.__done`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| harbour-start.html, harbour.html, harbour-moved.html | A page whose picture the test holds back, and one that sends the browser on to it. `window.__log` tells when it was whole and when it was used, `?news` changes a line once it has loaded, and what shows the times only works 0.4 s after that                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| late-controls.html                                   | controls that do nothing until a script takes them over `?late=` ms after the page, and others the browser handles by itself; `?heard` listens at the document from the start, `?marked` marks the button as a framework does; `window.__used` tells what was used                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| late-sign-in.html                                    | a sign-in form that nobody listens to, or only `?late=` ms after the page. `?form=` how it is sent: post, buttonPost, spaced (`post` misspelt), echo (a post with the password in its address), submit and later (by a script, at once or a moment later), stopped (its event goes nowhere), script, buttonScript and slow (`javascript:` addresses), order (sends an order and lets the browser go on), next (shows the next screen); what it holds: shown (password as text), card, code, search, nameless, renamed, element (a field of its own making), remember (a checkbox); where it is: frame, shadow; who listens: button, around, window, marked (heard at the document, marked as taken), redrawn (drawn anew by its script). `?beacon` counts every click; `window.__sent` counts |
| rows.html                                            | lists of rows with equal buttons and links; headings, rows, the text above and what a click says come from `window.__now`; a click goes to `window.__done`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| transfer.html                                        | a transfer form with the open account as a button in the header, from `window.__now.account`; what was sent goes to `window.__done`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| corner-shop.html                                     | a shop of several addresses in one file, to be served for every path under `/shop/`: start, all, deals (equal buttons), `item/<n>`, `product/<name>`, cart; its content comes from `window.__now` (`wordsAfter`: ms until lists have words)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
