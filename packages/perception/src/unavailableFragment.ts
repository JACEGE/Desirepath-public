/** Names passed on per document, and characters per name. */
const MAX_UNAVAILABLE = 12;
const MAX_NAME = 80;

/**
 * In-page fragment (after the collect and toggle fragments). Defines `unavailableChoices()`: the
 * choices a page shows but does not offer now ("fully booked"), by name and role. Only what is
 * chosen from: a disabled button usually waits for a field, and a fixed checkbox that is on is done.
 */
export const UNAVAILABLE_FRAGMENT = String.raw`
var CHOICE_ROLES = {radio:1,checkbox:1,switch:1,option:1,menuitemradio:1,menuitemcheckbox:1};
function isOn(el) { return el.checked === true || el.getAttribute('aria-checked') === 'true'; }
/** Its name, else the text of its row. */
function choiceName(el, role) {
  var row = el.closest('label,li,tr,[role=row],[role=listitem]');
  return nameOf(el, role) || (row ? norm(contentText(row, row)) : '');
}
function unavailableChoices() {
  var out = [];
  deepElements(document).forEach(function (el) {
    if (out.length >= ${MAX_UNAVAILABLE} || el.tagName === 'OPTION') return;
    if (!el.matches(':disabled,[aria-disabled="true"]')) return;
    var role = roleOf(el);
    if (!CHOICE_ROLES[role] || isOn(el) || !(labelOf(el) || isPainted(el))) return;
    var name = choiceName(el, role);
    if (name) out.push(name.slice(0, ${MAX_NAME}) + ' (' + role + ')');
  });
  return out.length ? out : undefined;
}
`;
