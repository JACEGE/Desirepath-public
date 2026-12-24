/** Characters of a text that can still be a label. */
const MAX_LABEL = 60;
/** Px between a field and its label: on the same line, and above it. */
const MAX_ASIDE = 300;
const MAX_ABOVE = 40;
/** How far up the text may stand, seen from the field. */
const MAX_LEVELS = 4;

/**
 * In-page fragment for form fields the page gives no accessible name. `derivedName(el, role, box,
 * others)` returns `{ text, from }`: the text right next to the field, unless it may belong to
 * another control; else the name (or value) the page's code uses; else what a select shows now.
 * `others` = the exposed controls of the document. Uses the collect, field and toggle fragments.
 */
export const NEARBY_FRAGMENT = String.raw`
var NAMED_BY_TEXT = {textbox:1,searchbox:1,combobox:1,listbox:1,spinbutton:1,slider:1,checkbox:1,radio:1,switch:1};
var TOGGLES = {checkbox:1,radio:1,switch:1};
/** What a label never reaches out of. */
var GROUP = 'tr,li,fieldset,form,table,section,article,main,nav,header,footer,dialog,body,[role=row],[role=listitem],[role=dialog],[role=group],[role=radiogroup]';
var FIELD = 'input:not([type=hidden]),select,textarea,button';
function asLabel(text) {
  var label = norm(text).replace(/[\s:\uff1a*]+$/, '');
  var sentence = /[!\u2026\u3002\uff01]$/.test(label) || (/\.$/.test(label) && label.split(' ').length > 3);
  return label.length <= ${MAX_LABEL} && !sentence ? label : '';
}
function belongsToOther(n, others) {
  if (n.matches(FIELD) || n.querySelector(FIELD)) return true;
  if (others.some(function (o) { return n.contains(o); })) return true;
  var labels = Array.from(n.querySelectorAll('label'));
  if (labels.concat(n).some(function (l) { return !!l.control; })) return true;
  return !!n.id && !!n.getRootNode().querySelector('[aria-labelledby~=' + JSON.stringify(n.id) + ']');
}
function isBeside(node, box) {
  var range = document.createRange();
  range.selectNodeContents(node);
  var text = range.getBoundingClientRect();
  var aside = Math.max(box.left - text.right, text.left - box.right);
  if (text.top < box.bottom && text.bottom > box.top) return aside <= ${MAX_ASIDE};
  return aside < 0 && text.bottom <= box.top && box.top - text.bottom <= ${MAX_ABOVE};
}
/** The nearest text before or after the field with no other control in between; null when there is none. */
function textBeside(el, box, others, way) {
  var n = el;
  for (var up = 0; n && up < ${MAX_LEVELS}; up++, n = n.parentElement) {
    if (up > 0 && n.matches(GROUP)) return null;
    for (var s = n[way]; s; s = s[way]) {
      if (s.nodeType === 1) {
        if (!s.checkVisibility({ visibilityProperty: true })) continue;
        if (belongsToOther(s, others)) return null;
      } else if (s.nodeType !== 3) continue;
      var text = s.nodeType === 3 ? s.data : contentText(s, s);
      if (!/\p{L}/u.test(text)) continue;
      var label = isBeside(s, box) ? asLabel(text) : '';
      return label ? { label: label, at: s } : null;
    }
  }
  return null;
}
/** On its far side the text touches a checkbox or radio without a name, so it may be that one's. */
function mayBeToggles(text, way) {
  var s = text.at[way];
  while (s && s.nodeType !== 1) s = norm(s.data || '') ? null : s[way];
  return !!s && isToggle(s) && !nameOf(s, s.type);
}
function labelBeside(el, role, box, others) {
  var before = textBeside(el, box, others, 'previousSibling');
  if (before && mayBeToggles(before, 'previousSibling')) before = null;
  if (!TOGGLES[role]) return before ? before.label : '';
  var after = textBeside(el, box, others, 'nextSibling');
  if (before && after && mayBeToggles(after, 'nextSibling')) return '';
  return after ? after.label : before ? before.label : '';
}
/** "accountSelect" and "user_name" say something, "ctl00$x" and "q" do not. */
function asWords(code) {
  var words = norm(code.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replace(/[_.\[\]-]+/g, ' '));
  return words.length <= ${MAX_LABEL} && /^\p{L}{2}[\p{L}\d ]*$/u.test(words) && !/\d{3}/.test(words) ? words : '';
}
function derivedName(el, role, box, others) {
  if (!NAMED_BY_TEXT[role] || isEditorBody(el)) return undefined;
  var label = labelBeside(el, role, box, others);
  if (label) return { text: label, from: 'text' };
  var own = isToggle(el) && el.value !== 'on' ? asWords(el.value) : '';
  var code = own || asWords(el.getAttribute('name') || '');
  if (code) return { text: code, from: 'attribute' };
  var chosen = el.tagName === 'SELECT' && el.selectedOptions[0] ? optionText(el.selectedOptions[0]) : '';
  return chosen ? { text: chosen, from: 'choice' } : undefined;
}
`;
