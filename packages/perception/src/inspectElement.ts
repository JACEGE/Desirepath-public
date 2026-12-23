import { z } from "zod";
import { COLLECT_FRAGMENT } from "./collectFragment.js";
import { ID_ATTRIBUTE } from "./rawCandidate.js";
import { SCRIPT_CLICK_FRAGMENT } from "./scriptClickFragment.js";
import { SIGNATURE_FRAGMENT } from "./tagged.js";

/** What acting on an element that perception did not choose would really touch. */
export const InspectedElementSchema = z.object({
  tag: z.string(),
  password: z.boolean(),
  /** Id of the listed candidate that would react: the element, what it labels, or what it is part of. */
  listedId: z.string().optional(),
  /** That candidate is the element itself (or what it labels). */
  listed: z.boolean(),
  /** Everything between the clicked point and the page that can react to the click, by name. */
  controls: z.array(z.object({ role: z.string(), name: z.string() })),
  /** Centre of the element, relative to its padding box; absent when it is outside the viewport. */
  point: z.object({ x: z.number(), y: z.number() }).optional(),
  /** Something else lies over that centre. */
  coveredBy: z.string().optional(),
  /** The point shows something that cannot be read: a frame, a canvas, a closed component. */
  opaque: z.boolean(),
  /** The keyboard goes to this element (or into it). */
  focused: z.boolean(),
});
export type InspectedElement = z.infer<typeof InspectedElementSchema>;

const BODY = String.raw`
var OPAQUE = {IFRAME:1,FRAME:1,CANVAS:1,OBJECT:1,EMBED:1};
/** Tags that may carry a closed shadow root, of which a page script sees nothing. */
var HOST = {ARTICLE:1,ASIDE:1,BLOCKQUOTE:1,DIV:1,FOOTER:1,H1:1,H2:1,H3:1,H4:1,H5:1,H6:1,HEADER:1,MAIN:1,NAV:1,P:1,SECTION:1,SPAN:1};
var OWN_TEXT = 80, CONTROL_TEXT = 200;
function currentId(n) {
  var id = n.getAttribute('${ID_ATTRIBUTE}');
  return id && n.__desirepath === id + '|' + signatureOf(n) ? id : null;
}
function nearestListed(start) {
  for (var n = start; n; n = renderedParent(n)) {
    if (currentId(n)) return { id: currentId(n), at: n };
    if (n.tagName === 'LABEL' && n.control && currentId(n.control)) return { id: currentId(n.control), at: n };
  }
  return null;
}
function deepHit(x, y) {
  var hit = document.elementFromPoint(x, y);
  while (hit && hit.shadowRoot) {
    var inner = hit.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === hit) break;
    hit = inner;
  }
  return hit;
}
function deepActive() {
  var a = document.activeElement;
  while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
  return a;
}
var controls = [];
function note(role, name) {
  var known = controls.some(function (c) { return c.role === role && c.name === name; });
  if (name && !known) controls.push({ role: role, name: name });
}
function noteText(n) {
  var text = norm(contentText(n, n));
  if (text.length <= OWN_TEXT) note('generic', text);
}
function noteChain(start) {
  for (var n = start; n; n = renderedParent(n)) {
    var role = n.matches(SELECTOR) ? roleOf(n) : scriptRole(n);
    if (!role && n.tagName !== 'LABEL') continue;
    var name = nameOf(n, role || 'generic');
    if (currentId(n) || name.length <= CONTROL_TEXT) note(role || 'generic', name);
    if (n.tagName === 'LABEL' && n.control) note(roleOf(n.control) || 'generic', nameOf(n.control, roleOf(n.control) || 'generic'));
  }
}
var rects = el.getClientRects(), rect = rects[0], bounds = el.getBoundingClientRect();
var hit = null, point;
if (rect) {
  var x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
  hit = deepHit(x, y);
  var style = getComputedStyle(el);
  if (hit) point = { x: x - bounds.x - parseFloat(style.borderLeftWidth), y: y - bounds.y - parseFloat(style.borderTopWidth) };
}
var mine = hit && isInside(el, hit);
var touched = mine ? hit : el;
noteChain(touched);
noteText(touched);
noteText(el);
['aria-label', 'title', 'alt'].forEach(function (a) { note('generic', norm(touched.getAttribute(a) || '')); });
if (hit && !mine) noteChain(hit);
var option = el.getAttribute('aria-activedescendant');
option = option && el.getRootNode().getElementById(option);
if (option) note('option', nameOf(option, 'option'));
var found = nearestListed(touched);
var empty = !touched.shadowRoot && !norm(touched.textContent || '') && !touched.childElementCount;
var closed = empty && (HOST[touched.tagName] || touched.tagName.indexOf('-') > 0) && !found;
var active = deepActive();
var inputLike = el.tagName === 'INPUT' ? (el.getAttribute('type') || '').toLowerCase() : '';
return {
  tag: el.tagName.toLowerCase(),
  password: inputLike === 'password',
  listedId: found ? found.id : undefined,
  listed: !!found && (found.at === el || isInside(el, found.at)),
  controls: controls,
  point: point,
  coveredBy: hit && !mine ? hit.tagName.toLowerCase() + ' ' + norm(hit.textContent || '').slice(0, 60) : undefined,
  opaque: !!(OPAQUE[el.tagName] || OPAQUE[touched.tagName] || closed),
  focused: !!active && isInside(el, active)
};
`;

/** Runs on the element; constant code, see FRAME_PROBE for why it is built from text. */
export const INSPECT_ELEMENT = new Function(
  "el",
  `${SIGNATURE_FRAGMENT}${COLLECT_FRAGMENT}${SCRIPT_CLICK_FRAGMENT}${BODY}`,
) as (element: unknown) => unknown;
