import { COLLECT_FRAGMENT } from "./collectFragment.js";
import { ID_ATTRIBUTE } from "./rawCandidate.js";
import { SIGNATURE_FRAGMENT } from "./tagged.js";
import { TOGGLE_FRAGMENT } from "./toggleFragment.js";
import { REACHABILITY_FRAGMENT } from "./reachabilityFragment.js";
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
document.querySelectorAll('[__ATTR__]').forEach(function (e) { e.removeAttribute('__ATTR__'); });
var CONTAINER = 'li,tr,article,[role=listitem],[role=row],[role=article],fieldset,section';
var boxText = new Map();
var CONTEXT_MAX_BOX = 300;
/** Text of the nearest card/row around el minus el's own name: what tells identical buttons apart. A box
 * with more text than a card has (a whole section) tells nothing, and is read once, not per element. */
function contextOf(el, name) {
  var box = el.closest(CONTAINER);
  if (!box) return undefined;
  if (!boxText.has(box)) {
    var raw = box.textContent || '';
    boxText.set(box, raw.length > CONTEXT_MAX_BOX * 2 ? null : norm(contentText(box, box)));
  }
  var full = boxText.get(box);
  if (!full || full.length > CONTEXT_MAX_BOX) return undefined;
  var text = norm(full.replace(name, ' '));
  return text ? text.slice(0, 80) : undefined;
}
var LANDMARKS = [['[role=search]', 'search'], ['nav,[role=navigation]', 'navigation'], ['header,[role=banner]', 'banner'], ['form,[role=form]', 'form'], ['main,[role=main]', 'main']];
function landmarkOf(el) {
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
var counts = {};
recs.forEach(function (r) {
  r.exposed = isExposed(r.el);
  if (!r.exposed || !r.name) return;
  r.key = r.role + '::' + r.name;
  r.nth = counts[r.key] || 0;
  counts[r.key] = r.nth + 1;
});
var out = [], tagged = [];
recs.forEach(function (r) {
  if (!r.exposed) return;
  var found = reach(r.el), reached = found.how;
  if (reached === REACH_NO) return;
  var id = 'c' + out.length + '-' + SERIAL;
  tagged.push(r.el);
  var b = found.surface.getBoundingClientRect();
  out.push({ id: id, role: r.role, name: r.name, actions: r.actions,
    box: { x: b.x, y: b.y, w: b.width, h: b.height },
    nth: r.nth || 0, count: r.key ? counts[r.key] : 0, xpath: xpathOf(r.el), status: statusOf(r.el, r.role, reached === REACH_LATER),
    editor: isEditorBody(r.el) || undefined,
    landmark: landmarkOf(r.el), form: formOf(r.el, r.role),
    // An unnamed checkbox is only told apart by the text of its row.
    context: (r.key && counts[r.key] > 1) || (!r.name && isToggle(r.el)) ? contextOf(r.el, r.name) : undefined });
});
// Tag after all reads: a write between two layout reads would force a layout per element.
tagged.forEach(function (el, i) {
  var id = out[i].id;
  el.setAttribute('__ATTR__', id);
  el.__desirepath = id + '|' + signatureOf(el);
});
return out;
`;

/**
 * Builds the full in-page script (an expression evaluating to the raw candidate array). `serial`
 * is part of every candidate id, so that no two evaluations (snapshots, frames) share one.
 */
export function buildPerceptionScript(serial = 0): string {
  const main = MAIN.replaceAll("__ATTR__", ID_ATTRIBUTE);
  return `(function () {var SERIAL = ${serial};${SIGNATURE_FRAGMENT}${COLLECT_FRAGMENT}${SCRIPT_CLICK_FRAGMENT}${TOGGLE_FRAGMENT}${REACHABILITY_FRAGMENT}${main}})()`;
}
