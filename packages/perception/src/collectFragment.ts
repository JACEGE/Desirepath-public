/**
 * In-page (plain JS) fragment. Defines `collectElements()` returning
 * `[{ el, role, name, actions }]` for every interactive element (order: deepElements, open shadow roots
 * included, hidden or not; filtering happens in reachability). Script-only clickables come from scriptRole(). Name = simplified accname: aria-labelledby,
 * aria-label, native labels, content (for content roles), value/alt, placeholder, title.
 */
export const COLLECT_FRAGMENT = String.raw`
var INTERACTIVE = {button:1,link:1,textbox:1,searchbox:1,combobox:1,listbox:1,checkbox:1,radio:1,tab:1,menuitem:1,menuitemcheckbox:1,menuitemradio:1,switch:1,option:1,slider:1,spinbutton:1,treeitem:1};
var FROM_CONTENT = {button:1,link:1,tab:1,menuitem:1,menuitemcheckbox:1,menuitemradio:1,option:1,checkbox:1,radio:1,switch:1,treeitem:1,generic:1};
var SELECTOR = 'button,a[href],area[href],input,select,textarea,summary,[role],[contenteditable],[onclick],[tabindex]';
/** Every element of a tree in DOM order, then those of the open shadow roots in it: the order in
 * which Playwright counts matches (nth). */
function deepElements(root) {
  var out = Array.from(root.querySelectorAll('*'));
  var inner = out.filter(function (el) { return el.shadowRoot; });
  return inner.reduce(function (all, el) { return all.concat(deepElements(el.shadowRoot)); }, out);
}
/** Parent in the tree as rendered: from a slotted node to its slot, from a shadow root to its host. */
function renderedParent(node) {
  return node.assignedSlot || node.parentElement || (node.getRootNode && node.getRootNode().host) || null;
}
function isInside(box, el) {
  for (var n = el; n; n = renderedParent(n)) if (n === box) return true;
  return false;
}
function norm(s) { return String(s).replace(/\s+/g, ' ').trim(); }
function implicitRole(el) {
  var tag = el.tagName.toLowerCase();
  if (tag === 'button') return 'button';
  if (tag === 'a' || tag === 'area') return el.hasAttribute('href') ? 'link' : null;
  if (tag === 'select') return (el.multiple || el.size > 1) ? 'listbox' : 'combobox';
  if (tag === 'textarea') return 'textbox';
  if (tag === 'input') {
    // The property, not the attribute: a type the browser does not know is a text field.
    var t = el.type;
    if (t === 'button' || t === 'submit' || t === 'reset' || t === 'image') return 'button';
    if (t === 'checkbox' || t === 'radio') return t;
    if (t === 'range') return 'slider';
    if (t === 'number') return 'spinbutton';
    if (t === 'search') return el.hasAttribute('list') ? 'combobox' : 'searchbox';
    if (t === 'text' || t === 'email' || t === 'tel' || t === 'url') return el.hasAttribute('list') ? 'combobox' : 'textbox';
    // password, date, time, datetime-local, month, week and color: what Playwright calls them, too.
    return 'textbox';
  }
  // No role of its own that a locator could use, but it opens and closes its <details>.
  if (tag === 'summary' && el.parentElement && el.parentElement.tagName === 'DETAILS') return 'generic';
  var ce = el.getAttribute('contenteditable');
  if (ce !== null && ce !== 'false') return 'textbox';
  return null;
}
function roleOf(el) {
  var explicit = (el.getAttribute('role') || '').trim().split(/\s+/)[0];
  if (explicit && INTERACTIVE[explicit]) return explicit;
  var implicit = implicitRole(el);
  if (implicit) return implicit;
  if (el.hasAttribute('onclick') || (el.hasAttribute('tabindex') && el.tabIndex >= 0 && getComputedStyle(el).cursor === 'pointer')) return 'generic';
  return null;
}
/** The body of a rich text editor's document (designMode or contenteditable). */
function isEditorBody(el) { return el === document.body && el.isContentEditable; }
function actionsOf(el, role) {
  if (el.tagName === 'SELECT') return ['select'];
  if (el.tagName === 'INPUT' && el.type === 'range') return ['fill'];
  if (role === 'textbox' || role === 'searchbox' || role === 'spinbutton') return ['fill'];
  if (role === 'combobox') return el.tagName === 'INPUT' ? ['fill'] : ['click'];
  return ['click'];
}
/** The text of 'root' as read aloud; 'skip' = an element of it to leave out. */
function contentText(node, root, skip, read) {
  if (node === skip) return '';
  if (node.nodeType === 3) return node.data;
  if (node.nodeType !== 1) return '';
  if (node !== root) {
    if (node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true') return '';
    var cs = getComputedStyle(node);
    if (cs.display === 'none' || cs.visibility === 'hidden') return '';
    var tag = node.tagName;
    if (tag === 'IMG') return node.getAttribute('alt') || '';
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return '';
  }
  var out = '';
  var slotted = node.tagName === 'SLOT' ? node.assignedNodes() : [];
  (slotted.length ? slotted : Array.from(node.childNodes)).forEach(function (c) { out += read ? read(c) : contentText(c, root, skip); });
  if (node !== root && cs.display !== 'inline') out = ' ' + out + ' ';
  return out;
}
function nameOf(el, role) {
  var lb = el.getAttribute('aria-labelledby');
  if (lb) {
    var t = lb.split(/\s+/).map(function (id) { var n = el.getRootNode().getElementById(id); return n ? contentText(n, n) : ''; }).join(' ');
    if (norm(t)) return norm(t);
  }
  var al = el.getAttribute('aria-label');
  if (al && norm(al)) return norm(al);
  var tag = el.tagName;
  var type = (el.getAttribute('type') || '').toLowerCase();
  if (tag === 'INPUT' && (type === 'button' || type === 'submit' || type === 'reset')) {
    var v = el.getAttribute('value');
    if (v && norm(v)) return norm(v);
    if (type === 'submit') return 'Submit';
    if (type === 'reset') return 'Reset';
  }
  if (tag === 'INPUT' && type === 'image' && el.getAttribute('alt')) return norm(el.getAttribute('alt'));
  if (el.labels && el.labels.length) {
    var lt = Array.prototype.map.call(el.labels, function (l) { return contentText(l, l); }).join(' ');
    if (norm(lt)) return norm(lt);
  }
  if (FROM_CONTENT[role]) {
    var ct = norm(contentText(el, el));
    if (ct) return ct;
  }
  var ph = el.getAttribute('placeholder');
  if (ph && norm(ph)) return norm(ph);
  var title = el.getAttribute('title');
  return title ? norm(title) : '';
}
function statusOf(el, role, offscreen) {
  var st = {};
  if (offscreen) st.offscreen = true;
  if (el.tagName === 'SELECT') st.hasSelection = el.selectedIndex >= 0 && el.value !== '';
  else if (role === 'textbox' || role === 'searchbox' || role === 'spinbutton' || (role === 'combobox' && el.tagName === 'INPUT')) {
    var text = el.isContentEditable && !('value' in el) ? el.textContent : el.value;
    // A color field always holds one, chosen or not.
    if (el.type !== 'color') st.filled = !!text && text.trim() !== '';
  }
  if (role === 'checkbox' || role === 'radio' || role === 'switch' || role === 'menuitemcheckbox' || role === 'menuitemradio') {
    st.checked = typeof el.checked === 'boolean' ? el.checked : el.getAttribute('aria-checked') === 'true';
  }
  var chosen = el.getAttribute('aria-selected') || el.getAttribute('aria-pressed');
  if (chosen === 'true' || chosen === 'false') st.selected = chosen === 'true';
  var ex = el.getAttribute('aria-expanded');
  if (ex === 'true' || ex === 'false') st.expanded = ex === 'true';
  else if (el.tagName === 'SUMMARY' && el.parentElement) st.expanded = el.parentElement.open === true;
  if (el.disabled === true || el.getAttribute('aria-disabled') === 'true') st.disabled = true;
  return st;
}
function collectElements() {
  var out = [];
  deepElements(document).forEach(function (el) {
    // A file field opens the system's file dialog, which nobody here can (or should) operate.
    if (el.tagName === 'INPUT' && (el.type === 'hidden' || el.type === 'file')) return;
    var role = el.matches(SELECTOR) ? roleOf(el) : null;
    if (!role && isEditorBody(el)) role = 'textbox';
    if (!role) role = scriptRole(el);
    if (!role) return;
    out.push({ el: el, role: role, name: nameOf(el, role), actions: actionsOf(el, role) });
  });
  return out;
}
`;
