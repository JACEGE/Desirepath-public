import { COLLECT_FRAGMENT } from "./collectFragment.js";
import { COVER_FRAGMENT } from "./coverFragment.js";
import { FIELD_FRAGMENT } from "./fieldFragment.js";
import { NEARBY_FRAGMENT } from "./nearbyFragment.js";
import { ID_ATTRIBUTE } from "./rawCandidate.js";
import { SIGNATURE_FRAGMENT } from "./tagged.js";
import { TOGGLE_FRAGMENT } from "./toggleFragment.js";
import { REACHABILITY_FRAGMENT } from "./reachabilityFragment.js";
import { ROW_FRAGMENT } from "./rowFragment.js";
import { SCRIPT_CLICK_FRAGMENT } from "./scriptClickFragment.js";

/**
 * In-page entry point: tags every candidate that is reachable now or after scrolling (those get
 * `status.offscreen`) with ID_ATTRIBUTE, computes how many
 * exposed elements share a role+name (so locators can disambiguate with nth) and returns the
 * raw candidate records. Elements whose role+name repeats also get a short `context` (their card/row text). Runs after the collect and reachability fragments.
 */
const MAIN = String.raw`
function xpathOf(el) {
  var parts = [];
  for (var n = el; n && n.nodeType === 1; n = n.parentNode) {
    var i = 1;
    for (var s = n.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === n.tagName) i++;
    parts.unshift(n.tagName.toLowerCase() + '[' + i + ']');
  }
  return '/' + parts.join('/');
}
if (TAGS) deepElements(document).forEach(function (e) { e.removeAttribute('__ATTR__'); });
var ROW = 'li,tr,article,[role=listitem],[role=row],[role=article],fieldset,section';
var isShort = new Map();
var CONTEXT_MAX_BOX = 300;
/** The card of one of several equal controls, whatever its markup: the largest box without another of them. */
function cardOf(el, twins) {
  var box = el;
  for (var p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (twins.some(function (t) { return t !== el && p.contains(t); })) break;
    box = p;
  }
  return box;
}
/** The text without the first place where the name stands as whole words. */
function withoutName(text, name) {
  var letter = /[\p{L}\p{N}]/u;
  for (var at = text.indexOf(name); name && at >= 0; at = text.indexOf(name, at + 1)) {
    var end = at + name.length;
    if (!letter.test(text[at - 1] || '') && !letter.test(text[end] || '')) return text.slice(0, at) + ' ' + text.slice(end);
  }
  return text;
}
/** Text of a box minus the element's own: what tells identical buttons apart. A name from elsewhere (a
 * label) is taken out of the text. A box with more text than a card has (a whole section) tells nothing. */
function textAround(box, r) {
  if (!box) return undefined;
  if (!isShort.has(box)) isShort.set(box, (box.textContent || '').length <= CONTEXT_MAX_BOX * 2);
  if (!isShort.get(box)) return undefined;
  var around = norm(contentText(box, box, r.el));
  if (around.length > CONTEXT_MAX_BOX) return undefined;
  var named = norm(contentText(r.el, r.el)).indexOf(r.name) >= 0;
  var text = named ? around : norm(withoutName(around, r.name));
  return text ? text.slice(0, 80) : undefined;
}
function contextOf(r) {
  var twins = r.key ? elements[r.key] : [];
  if (twins.length > 1) return textAround(cardOf(r.el, twins), r) || textAround(r.el.closest(ROW), r);
  // An unnamed checkbox is only told apart by the text of its row.
  return !r.name && isToggle(r.el) ? textAround(r.el.closest(ROW), r) : undefined;
}
var LANDMARKS = [['[role=search]', 'search'], ['nav,[role=navigation]', 'navigation'], ['header,[role=banner]', 'banner'], ['form,[role=form]', 'form'], ['main,[role=main]', 'main']];
var onTop = new Map();
/** In a dialog, or in a layer fixed over the page that is not its navigation or header. */
function isOnTop(n) {
  if (!n || n === document.body) return false;
  if (!onTop.has(n)) onTop.set(n, isLayer(n) || (styleOf(n).position !== 'fixed' && isOnTop(renderedParent(n))));
  return onTop.get(n);
}
function isLayer(n) {
  if (n.matches('dialog,[role=dialog],[role=alertdialog],[aria-modal=true]')) return true;
  return styleOf(n).position === 'fixed' && !n.matches('nav,header,[role=navigation],[role=banner]') && !n.querySelector('nav,[role=navigation]');
}
function landmarkOf(el) {
  if (isOnTop(el)) return 'dialog';
  for (var i = 0; i < LANDMARKS.length; i++) if (el.closest(LANDMARKS[i][0])) return LANDMARKS[i][1];
  return undefined;
}
/** Names of the controls that submit el's form (max 5; '' = unnamed). Only for text fields in a <form>. */
function formOf(el, role) {
  if (role !== 'textbox' && role !== 'searchbox' && role !== 'combobox') return undefined;
  var form = el.form || el.closest('form');
  if (!form) return undefined;
  var submits = Array.prototype.filter.call(form.elements, function (e) { return e.type === 'submit' || e.type === 'image'; });
  return { submits: submits.slice(0, 5).map(function (b) { return nameOf(b, 'button').slice(0, 80); }) };
}
var recs = collectElements();
var elements = {};
recs.forEach(function (r) {
  r.exposed = isExposed(r.el);
  if (!r.exposed || !r.name) return;
  r.key = r.role + '::' + r.name;
  var twins = elements[r.key] || (elements[r.key] = []);
  r.nth = twins.push(r.el) - 1;
});
var exposed = recs.filter(function (r) { return r.exposed; }).map(function (r) { return r.el; });
var out = [], tagged = [];
recs.forEach(function (r) {
  if (!r.exposed) return;
  var found = reach(r.el), reached = found.how;
  if (reached === REACH_NO) return;
  var id = 'c' + out.length + '-' + SERIAL;
  tagged.push(r.el);
  var b = found.surface.getBoundingClientRect();
  var context = contextOf(r);
  out.push({ id: id, role: r.role, name: r.name, actions: r.actions,
    box: { x: b.x, y: b.y, w: b.width, h: b.height },
    nth: r.nth || 0, count: r.key ? elements[r.key].length : 0, xpath: xpathOf(r.el), status: statusOf(r.el, r.role, reached === REACH_LATER),
    editor: isEditorBody(r.el) || undefined,
    landmark: landmarkOf(r.el), form: formOf(r.el, r.role),
    format: formatOf(r.el), options: optionsOf(r.el), context: context,
    derived: r.name || context ? undefined : derivedName(r.el, r.role, b, exposed) });
});
addRows(out, tagged, elements);
// Tag after all reads: a write between two layout reads would force a layout per element.
if (TAGS) tagged.forEach(function (el, i) {
  var id = out[i].id;
  el.setAttribute('__ATTR__', id);
  el.__desirepath = id + '|' + signatureOf(el);
});
return out;
`;

/**
 * Builds the full in-page script (an expression evaluating to the raw candidate array). `serial`
 * is part of every candidate id, so that no two evaluations (snapshots, frames) share one. Without
 * `tags` nothing is written into the page.
 */
export function buildPerceptionScript(serial = 0, tags = true): string {
  const main = MAIN.replaceAll("__ATTR__", ID_ATTRIBUTE);
  return `(function () {var SERIAL = ${serial}, TAGS = ${tags};${SIGNATURE_FRAGMENT}${COLLECT_FRAGMENT}${FIELD_FRAGMENT}${SCRIPT_CLICK_FRAGMENT}${TOGGLE_FRAGMENT}${NEARBY_FRAGMENT}${COVER_FRAGMENT}${REACHABILITY_FRAGMENT}${ROW_FRAGMENT}${main}})()`;
}
