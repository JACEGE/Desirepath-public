/** Options passed on per select, and characters per option (cut between words). */
const MAX_OPTIONS = 15;
const MAX_OPTION = 60;

/**
 * In-page fragment about native form fields. `optionsOf(el)`: what a select shows and offers. Defines `formatOf(el)`: what a field with a format of its
 * own takes, in words for a model; undefined for free text. The page's own limits are only passed
 * on when they are plain numbers, dates or times.
 */
export const FIELD_FRAGMENT = String.raw`
var FIELD_FORMATS = {date:'YYYY-MM-DD','datetime-local':'YYYY-MM-DDTHH:MM',time:'HH:MM (24 h)',month:'YYYY-MM',week:'YYYY-Www',color:'#rrggbb',range:'a number',number:'a number'};
function limitOf(el, attribute) {
  var v = (el.getAttribute(attribute) || '').trim();
  return /^[-+\d.:TW]{1,20}$/.test(v) ? v : '';
}
function formatOf(el) {
  var format = el.tagName === 'INPUT' && FIELD_FORMATS[el.type];
  if (!format) return undefined;
  var slides = el.type === 'range';
  var min = limitOf(el, 'min') || (slides ? '0' : ''), max = limitOf(el, 'max') || (slides ? '100' : '');
  var step = slides ? limitOf(el, 'step') : '';
  return format + (min && ' from ' + min) + (max && ' to ' + max) + (step && ' in steps of ' + step);
}
function optionText(o) {
  var text = o.label.replace(/\s+/g, ' ').trim();
  return text.length > ${MAX_OPTION} ? text.slice(0, ${MAX_OPTION}).replace(/\s\S*$/, '') : text;
}
function isOff(o) { return o.disabled || (o.parentElement.tagName === 'OPTGROUP' && o.parentElement.disabled); }
function optionsOf(el) {
  if (el.tagName !== 'SELECT') return undefined;
  var usable = Array.prototype.filter.call(el.options, function (o) { return !isOff(o) && optionText(o); });
  // Without a value it is only the "please choose".
  var off = Array.prototype.filter.call(el.options, function (o) { return isOff(o) && o.value && optionText(o); });
  var chosen = el.selectedOptions[0];
  return {
    chosen: chosen && { text: optionText(chosen), value: chosen.value },
    offered: usable.slice(0, ${MAX_OPTIONS}).map(optionText),
    more: Math.max(0, usable.length - ${MAX_OPTIONS}),
    unavailable: off.length ? off.slice(0, ${MAX_OPTIONS}).map(optionText) : undefined
  };
}
`;
