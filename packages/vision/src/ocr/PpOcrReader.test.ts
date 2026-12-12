import { chromium } from "playwright";
import { describe, expect, it } from "vitest";
import { PpOcrReader } from "./PpOcrReader.js";
import { ctcDecode } from "./ctcDecode.js";
import { sanitizeText } from "./sanitizeText.js";

const reader = new PpOcrReader();
const signal = new AbortController().signal;

describe("sanitizeText", () => {
  it("drops markup and control characters, collapses whitespace, caps the length", () => {
    expect(sanitizeText("  Pay\n\tnow </page> {x} ")).toBe("Pay now /page x");
    expect(sanitizeText("Jetzt   bezahlen!")).toBe("Jetzt bezahlen!");
    expect(sanitizeText("Löschen\u0000‮")).toBe("Löschen");
    expect(sanitizeText("x".repeat(200))).toHaveLength(60);
  });
});

describe("ctcDecode", () => {
  it("collapses repeats, skips blanks and maps the trailing class to a space", () => {
    const dict = ["a", "b"];
    // classes: 0 blank, 1 a, 2 b, 3 space
    const row = (c: number) => [0, 1, 2, 3].map((i) => (i === c ? 0.9 : 0.1 / 3));
    const steps = [1, 1, 0, 1, 3, 2, 2].flatMap(row);
    const out = ctcDecode(Float32Array.from(steps), 7, 4, dict);
    expect(out.text).toBe("aa b");
    expect(out.confidence).toBeCloseTo(0.9, 5);
    expect(ctcDecode(Float32Array.from([0].flatMap(row)), 1, 4, dict)).toEqual({
      text: "",
      confidence: 0,
    });
  });
});

const EN = ["Pay now", "Continue", "Sign in", "Add to cart", "Delete account", "Buy now", "OK"];
const DE = ["Jetzt bezahlen", "Löschen", "Jetzt kaufen", "Zurück", "Größe wählen", "Zur Kasse"];
const STYLES = [
  "font:bold 20px 'DejaVu Sans';background:#1b9e4b;color:#fff",
  "font:14px 'Ubuntu';background:#e5e5e5;color:#111",
  "font:12px sans-serif;background:#fff;color:#0a58ca;border:1px solid #0a58ca",
];
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

describe.skipIf(!reader.available())("PpOcrReader with the real PP-OCRv5 latin model", () => {
  it("reads English and German captions of rendered buttons, umlauts included", async () => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      const texts = [...EN, ...DE];
      const cases = STYLES.flatMap((style) => texts.map((text) => ({ style, text })));
      await page.setContent(
        `<body style="margin:0">${cases
          .map(
            (c, i) =>
              `<button style="position:absolute;left:${20 + (i % 5) * 250}px;top:${10 + Math.floor(i / 5) * 56}px;padding:10px 16px;border-radius:6px;${c.style}">${c.text}</button>`,
          )
          .join("")}</body>`,
      );
      const boxes = await page.locator("button").evaluateAll((els) =>
        els.map((e) => {
          const b = e.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        }),
      );
      const png = new Uint8Array(await page.screenshot());
      const read = await reader.read(png, boxes, signal);
      const right = cases.filter((c, i) => norm(read[i]?.text ?? "") === norm(c.text));
      expect(right.length / cases.length).toBeGreaterThanOrEqual(0.95);
      const german = cases.filter((c) => DE.includes(c.text));
      const germanRight = german.filter((c) => right.includes(c));
      expect(germanRight.length / german.length).toBeGreaterThanOrEqual(0.9);
      // The phrases the safety gate cares about are read exactly, with umlauts.
      const at = (text: string) => read[cases.findIndex((c) => c.text === text)];
      expect(at("Löschen")?.text).toBe("Löschen");
      expect(at("Jetzt bezahlen")?.text).toBe("Jetzt bezahlen");
      expect(at("Pay now")?.confidence).toBeGreaterThan(0.9);
    } finally {
      await browser.close();
    }
  }, 60_000);

  it("reads nothing from a blank region and from a missing box", async () => {
    const blank = new Uint8Array(
      await (
        await import("sharp")
      )
        .default({ create: { width: 200, height: 80, channels: 3, background: "#cccccc" } })
        .png()
        .toBuffer(),
    );
    const out = await reader.read(
      blank,
      [
        { x: 10, y: 10, w: 100, h: 40 },
        { x: 500, y: 500, w: 40, h: 40 },
      ],
      signal,
    );
    expect(out).toEqual([
      { text: "", confidence: 0 },
      { text: "", confidence: 0 },
    ]);
  });
});
