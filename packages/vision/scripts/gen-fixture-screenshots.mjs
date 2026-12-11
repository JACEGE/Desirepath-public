// Regenerates fixtures/screenshots/*.png and *.json (expected interactive element boxes).
// usage: node packages/vision/scripts/gen-fixture-screenshots.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const pages = ["login", "form", "list-filter"];
const out = join(root, "fixtures", "screenshots");
mkdirSync(out, { recursive: true });

// Runs inside the page: keep it self-contained (serialized by page.evaluate).
const collect = () => {
  const sel = "a[href], button, input:not([type=hidden]), select, textarea, [role=tab]";
  const isHit = (el, r) => {
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !!hit && (hit === el || el.contains(hit));
  };
  const isInView = (r) =>
    r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
  const isShown = (el, r) =>
    r.width > 0 && r.height > 0 && getComputedStyle(el).visibility === "visible";
  const describe = (el, r) => ({
    tag: el.tagName.toLowerCase(),
    name: (el.getAttribute("aria-label") || el.textContent || el.id || "").trim(),
    x: r.x,
    y: r.y,
    w: r.width,
    h: r.height,
  });
  return [...document.querySelectorAll(sel)]
    .filter((el) => !el.disabled)
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ el, r }) => isShown(el, r) && isInView(r) && isHit(el, r))
    .map(({ el, r }) => describe(el, r));
};

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
});
for (const name of pages) {
  await page.goto(pathToFileURL(join(root, "fixtures", "pages", `${name}.html`)).href);
  await page.screenshot({ path: join(out, `${name}.png`) });
  const elements = await page.evaluate(collect);
  writeFileSync(
    join(out, `${name}.json`),
    JSON.stringify({ viewport: { w: 1280, h: 800 }, elements }, null, 2) + "\n",
  );
  process.stdout.write(`${name}: ${elements.length} elements\n`);
}
await browser.close();
