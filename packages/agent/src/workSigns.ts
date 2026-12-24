/**
 * In-page fragment: signs that the page is still at work on the last step. Only what came with the step
 * counts, so that a page that always shows a spinner is not waited for. Uses the content signs.
 *
 * - `toldWork`: words that say so: "Loading" anywhere, a text ending in dots in a live region or in the
 *   control that was used, which is disabled now ("Saving...").
 * - `drawnWork`: a busy region, a progress bar without a value or a turning spinner. They say less, so
 *   they only count while the page's text is the same as before. A progress bar with a value is none: a
 *   task may want something done before it is full.
 */
export const WORK_SIGNS = String.raw`
var OFF = ':disabled,[aria-disabled="true"]';
var LIVE = '[aria-live]:not([aria-live="off"]),[role=status],[role=alert],output';
var CONTROL = 'a[href],button,label,summary,[role=button],[role=link],[role=menuitem],[role=tab]';
var BUTTON = 'button,input[type=submit],input[type=button],[role=button]';
var CHOICES = 'select,option,datalist';
var TO_COME = /^(?=.*\p{L}).{1,60}(\u2026|\.\.\.)$/u;
/** The button that was used, or what the page put in its place; not one that only came with the step. */
function isUsedButton(el, before) {
  var button = el.closest(BUTTON);
  return !!button && button.matches(OFF) && (before.buttons.has(button) || before.places.has(button.parentElement));
}
function tellsWork(el, text, before) {
  if (el.closest(CHOICES)) return false;
  if (TO_COME.test(text) && (el.closest(LIVE) || isUsedButton(el, before))) return true;
  return WAITING.test(text) && (!el.closest(CONTROL) || !!el.closest(OFF));
}
function toldWork(before) {
  var found = [];
  function look(el, raw) {
    if (!el || raw.length > 200) return;
    var text = raw.trim();
    if (text && tellsWork(el, text, before) && visible(el) && inView(el)) found.push(el);
  }
  var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (var node = walker.nextNode(); node; node = walker.nextNode()) look(node.parentElement, node.data);
  document.querySelectorAll('input[type=submit]:disabled,input[type=button]:disabled').forEach(function (el) { look(el, el.value); });
  return found;
}
function drawnWork() {
  return Array.from(document.querySelectorAll(SAID_BUSY)).filter(isSaidBusy)
    .concat(Array.from(document.querySelectorAll(DRAWN_BUSY)).filter(isDrawnBusy));
}
/** An empty spinner that shows up adds a line break to innerText. */
function wordsNow() { return document.body.innerText.replace(/\s+/g, ' ').trim(); }
function rememberWork(before) {
  before.words = wordsNow();
  var buttons = Array.from(document.querySelectorAll(BUTTON)).filter(function (el) { return !el.matches(OFF); });
  before.buttons = new WeakSet(buttons);
  before.places = new WeakSet(buttons.map(function (el) { return el.parentElement; }).filter(Boolean));
  before.work = new WeakSet(toldWork(before).concat(drawnWork()));
}
function showsWork() {
  var before = window.__desirepathBefore || { buttons: new WeakSet(), places: new WeakSet(), work: new WeakSet() };
  if (!document.body) return false;
  return toldWork(before).concat(drawnWork()).some(function (el) { return !before.work.has(el); });
}
function isWorking() {
  var before = window.__desirepathBefore;
  if (!before || !document.body) return false;
  function isNew(el) { return !before.work.has(el); }
  if (toldWork(before).some(isNew)) return true;
  return drawnWork().some(isNew) && wordsNow() === before.words;
}
`;
