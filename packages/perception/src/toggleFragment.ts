/** An invisible input smaller than this cannot be what the user clicks. */
const MIN_TOGGLE_SIZE = 8;

/**
 * In-page fragment for native checkboxes and radios that a design replaced: the input is
 * transparent (and still clickable), or shrunk/hidden with its <label> drawn instead. A toggle that
 * neither shows itself nor through a label stays out. Uses reachBox from the reachability fragment.
 */
export const TOGGLE_FRAGMENT = String.raw`
function isToggle(el) { return el.tagName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio'); }
function isPainted(el) { return el.checkVisibility({ checkOpacity: true, visibilityProperty: true }); }
/** The visible label of a toggle; undefined for anything else. */
function labelOf(el) {
  if (!isToggle(el) || !el.labels) return undefined;
  return Array.prototype.find.call(el.labels, function (l) {
    var r = l.getBoundingClientRect();
    return r.width >= 3 && r.height >= 3 && isPainted(l);
  });
}
function reachToggle(el) {
  var r = el.getBoundingClientRect();
  // Its own opacity may be 0 (clicks still land on it), but not that of what contains it.
  var own = r.width >= ${MIN_TOGGLE_SIZE} && r.height >= ${MIN_TOGGLE_SIZE} &&
    el.checkVisibility({ visibilityProperty: true }) && isPainted(el.parentElement || el);
  var how = own ? reachBox(el) : REACH_NO;
  if (how !== REACH_NO) return { how: how, surface: el };
  var label = labelOf(el);
  return label ? { how: reachBox(label), surface: label } : { how: REACH_NO, surface: el };
}
`;
