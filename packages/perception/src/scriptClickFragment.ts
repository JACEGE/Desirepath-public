/**
 * In-page fragment defining `scriptRole(el)`: a conservative guess that an element with no
 * interactive markup is clickable through a script listener. Returns 'generic' or null.
 *
 * - It has its own short text (1..60 chars, at most 3 child elements), no interactive descendant
 *   and no interactive ancestor (those are candidates themselves), and
 * - either it is a column header of a sortable table (aria-sort, or the table's class or id says
 *   "sort"), or its cursor is `pointer` while its parent's is not (the element where the pointer
 *   starts; a pointer inherited from a link or button is never a second candidate).
 */
export const SCRIPT_CLICK_FRAGMENT = String.raw`
var NOT_SCRIPT = {HTML:1,BODY:1,HEAD:1,SCRIPT:1,STYLE:1,LINK:1,META:1,NOSCRIPT:1,TEMPLATE:1,svg:1,path:1,LABEL:1,OPTION:1,OPTGROUP:1,IMG:1,PICTURE:1,VIDEO:1,AUDIO:1,CANVAS:1,IFRAME:1,TABLE:1,TBODY:1,THEAD:1,TR:1,UL:1,OL:1,P:1,H1:1,H2:1,H3:1,H4:1,H5:1,H6:1};
var INTERACTIVE_DESC = 'a[href],button,input,select,textarea,[role],[onclick],[tabindex],[contenteditable]';
var INTERACTIVE_ANC = 'a[href],button,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[onclick],label,select';
function sortableHeader(el) {
  if (el.tagName !== 'TH' && el.getAttribute('role') !== 'columnheader') return false;
  if (el.hasAttribute('aria-sort')) return true;
  var table = el.closest('table');
  return !!table && table.matches('[class*="sort" i],[id*="sort" i]');
}
function pointerStart(el) {
  if (getComputedStyle(el).cursor !== 'pointer') return false;
  return !el.parentElement || getComputedStyle(el.parentElement).cursor !== 'pointer';
}
function scriptRole(el) {
  if (NOT_SCRIPT[el.tagName] || el.childElementCount > 3) return null;
  var text = el.textContent;
  if (!text || text.length > 120) return null;
  var short = norm(text);
  if (!short || short.length > 60) return null;
  if (!sortableHeader(el) && !pointerStart(el)) return null;
  if (el.querySelector(INTERACTIVE_DESC)) return null;
  if (el.parentElement && el.parentElement.closest(INTERACTIVE_ANC)) return null;
  return 'generic';
}
`;
