import { COLLECT_FRAGMENT } from "./collectFragment.js";
import { ID_ATTRIBUTE } from "./rawCandidate.js";
import { REACHABILITY_FRAGMENT } from "./reachabilityFragment.js";

/**
 * In-page entry point: tags every reachable candidate with ID_ATTRIBUTE, computes how many
 * exposed elements share a role+name (so locators can disambiguate with nth) and returns the
 * raw candidate records. Runs after the collect and reachability fragments.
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
var recs = collectElements();
var counts = {};
recs.forEach(function (r) {
  r.exposed = isExposed(r.el);
  if (!r.exposed || !r.name) return;
  r.key = r.role + '::' + r.name;
  r.nth = counts[r.key] || 0;
  counts[r.key] = r.nth + 1;
});
var out = [];
recs.forEach(function (r) {
  if (!r.exposed || !isReachable(r.el)) return;
  var id = 'c' + out.length;
  r.el.setAttribute('__ATTR__', id);
  var b = r.el.getBoundingClientRect();
  out.push({ id: id, role: r.role, name: r.name, actions: r.actions,
    box: { x: b.x, y: b.y, w: b.width, h: b.height },
    nth: r.nth || 0, count: r.key ? counts[r.key] : 0, xpath: xpathOf(r.el), status: statusOf(r.el, r.role) });
});
return out;
`;

/** Builds the full in-page script (an expression evaluating to the raw candidate array). */
export function buildPerceptionScript(): string {
  const main = MAIN.replaceAll("__ATTR__", ID_ATTRIBUTE);
  return `(function () {${COLLECT_FRAGMENT}${REACHABILITY_FRAGMENT}${main}})()`;
}
