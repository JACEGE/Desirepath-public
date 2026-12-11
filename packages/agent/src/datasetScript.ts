import { z } from "zod";

export const LANDMARKS = ["banner", "navigation", "main", "dialog", "contentinfo"] as const;

export const LabelledBoxSchema = z.object({
  /** xywh in screenshot pixels (CSS px x devicePixelRatio). */
  box: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }),
  role: z.string(),
  landmark: z.enum(LANDMARKS).nullable(),
  /** In viewport and not covered by another element. */
  visible: z.boolean(),
});
export type LabelledBox = z.infer<typeof LabelledBoxSchema>;

/** In-page script: every interactive element with a non-empty box, its role, landmark, visibility. */
export const COLLECT_LABELLED_BOXES = String.raw`(() => {
  const dpr = window.devicePixelRatio || 1;
  const SEL = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=textbox],[role=combobox],[role=switch]';
  const INPUT_ROLES = { checkbox: 'checkbox', radio: 'radio', button: 'button', submit: 'button', reset: 'button', range: 'slider' };
  const roleOf = (el) => {
    const explicit = el.getAttribute('role');
    if (explicit) return explicit;
    const tag = el.tagName.toLowerCase();
    if (tag === 'a') return 'link';
    if (tag === 'button' || tag === 'summary') return 'button';
    if (tag === 'select') return 'combobox';
    if (tag === 'input') return INPUT_ROLES[(el.getAttribute('type') || 'text').toLowerCase()] || 'textbox';
    return 'textbox';
  };
  const LANDMARK_SEL = '[role=banner],[role=navigation],[role=main],[role=dialog],[role=contentinfo],header,nav,main,dialog,footer';
  const landmarkOf = (el) => {
    for (let n = el.closest(LANDMARK_SEL); n; n = n.parentElement && n.parentElement.closest(LANDMARK_SEL)) {
      const r = n.getAttribute('role'), t = n.tagName.toLowerCase();
      const name = r || { header: 'banner', nav: 'navigation', main: 'main', dialog: 'dialog', footer: 'contentinfo' }[t];
      if (['banner', 'navigation', 'main', 'dialog', 'contentinfo'].includes(name)) return name;
    }
    return null;
  };
  const isVisible = (el, r) => {
    const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    if (cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) return false;
    if (getComputedStyle(el).visibility === 'hidden') return false;
    const hit = document.elementFromPoint(cx, cy);
    return !!hit && (hit === el || el.contains(hit) || hit.contains(el));
  };
  const out = [];
  for (const el of document.querySelectorAll(SEL)) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    out.push({ box: { x: r.x * dpr, y: r.y * dpr, w: r.width * dpr, h: r.height * dpr },
      role: roleOf(el), landmark: landmarkOf(el), visible: isVisible(el, r) });
  }
  return out;
})()`;

export const LabelledBoxesSchema = z.array(LabelledBoxSchema);
