# Fixture pages

Self-contained, deterministic, no network. Serve statically (e.g. `python3 -m http.server`) or open via `file://`.
Note: Chromium does not persist cookies on `file://`, so `document.cookie` side effects (`session=1`) are only observable over http. localStorage works on both. The `fetch` POSTs (`/api/login`, `/api/contact`) are wrapped in try/catch; on a static server they return 404/501 and the UI proceeds anyway (the request is still observable as a non-GET).

"Reachable" = visible, in viewport (scrolled-in), not covered (elementFromPoint hits element), not disabled for actions. Names below are the Playwright accessible names (verified with `ariaSnapshot`).

Note on a11y tree vs reachability: `display:none`, `hidden` and `visibility:hidden` elements are absent from the aria snapshot; the off-screen and covered elements are PRESENT in the snapshot, so only geometry/hit-testing filters them.

## login.html

Title "Login Fixture". Side effects on Sign in: cookie `session=1`, POST `/api/login`. Log out clears the cookie.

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
