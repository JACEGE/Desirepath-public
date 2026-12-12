import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Candidate } from "@desirepath/core";
import { DomPerceiver } from "./DomPerceiver.js";

let browser: Browser;
let page: Page;
const perceiver = new DomPerceiver();

beforeAll(async () => {
  browser = await chromium.launch();
});
afterAll(async () => browser.close());
beforeEach(async () => {
  page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
});

const perceive = (): Promise<Candidate[]> => perceiver.perceive(page, new AbortController().signal);
const names = (cands: Candidate[]): string[] => cands.map((c) => c.name);
const offscreen = (cands: Candidate[]): string[] =>
  cands.filter((c) => c.status?.offscreen === true).map((c) => c.name);

describe("whole-page candidates", () => {
  it("offers a link far below the fold and keeps the set when the page scrolls", async () => {
    await page.setContent(
      `<a href="#a">Top</a><div style="height:1500px"></div><a href="#f">Form Authentication</a>`,
    );
    const top = await perceive();
    expect(names(top)).toEqual(["Top", "Form Authentication"]);
    expect(offscreen(top)).toEqual(["Form Authentication"]);
    await page.evaluate("window.scrollTo(0, document.body.scrollHeight)");
    const bottom = await perceive();
    expect(names(bottom)).toEqual(names(top));
    expect(offscreen(bottom)).toEqual(["Top"]);
  });

  it("offers all 300 links of a long list, in DOM order", async () => {
    const links = Array.from({ length: 300 }, (_, i) => `<li><a href="#l${i}">Item ${i}</a></li>`);
    await page.setContent(`<ul>${links.join("")}</ul>`);
    const cands = await perceive();
    expect(cands).toHaveLength(300);
    expect(cands[0]?.name).toBe("Item 0");
    expect(cands[299]?.name).toBe("Item 299");
    expect(offscreen(cands).length).toBeGreaterThan(200);
  });

  it("offers elements inside a scrolling container, not inside a collapsed or clipped one", async () => {
    await page.setContent(`
      <div style="height:100px;overflow:auto;width:300px">
        <div style="height:50px"><button>In view</button></div>
        <div style="height:400px"></div><button>Scrolled in container</button></div>
      <div style="max-height:0;overflow:hidden"><button>Collapsed menu</button></div>
      <div style="height:30px;width:100px;overflow:hidden"><div style="margin-left:500px"><button>Clipped sideways</button></div></div>`);
    const cands = await perceive();
    expect(names(cands)).toEqual(["In view", "Scrolled in container"]);
    expect(offscreen(cands)).toEqual(["Scrolled in container"]);
  });

  it("keeps hidden-by-position elements out (skip links, off-canvas, fixed offscreen)", async () => {
    await page.setContent(`
      <a href="#m" style="position:absolute;left:-9999px">Skip to content</a>
      <a href="#n" style="position:absolute;top:-60px;left:0">Skip to nav</a>
      <button style="position:fixed;top:5000px">Fixed away</button>
      <button style="visibility:hidden">Invisible</button><button hidden>Hidden attr</button>
      <button>Visible</button>`);
    expect(names(await perceive())).toEqual(["Visible"]);
  });

  it("offers nothing behind a modal dialog, also below the fold", async () => {
    await page.setContent(`
      <button>Behind visible</button><div style="height:2000px"></div><button>Behind far</button>
      <dialog id="d"><button>Close</button><input aria-label="Email" /></dialog>`);
    await page.evaluate("document.getElementById('d').showModal()");
    expect(names(await perceive())).toEqual(["Close", "Email"]);
  });

  it("offers nothing behind an aria-modal overlay or a covering backdrop", async () => {
    await page.setContent(`
      <button>Behind visible</button><div style="height:2000px"></div><button>Behind far</button>
      <div style="position:fixed;inset:0;background:#0008;z-index:9">
        <div role="dialog" aria-modal="true" style="background:#fff;margin:100px"><button>Accept</button></div>
      </div>`);
    expect(names(await perceive())).toEqual(["Accept"]);
    await page.setContent(`
      <button>Behind visible</button><div style="height:2000px"></div><button>Behind far</button>
      <div style="position:fixed;inset:0;background:#0008;z-index:9"></div>
      <div style="position:fixed;top:100px;left:100px;z-index:10;background:#fff"><button>Plain popup</button></div>`);
    expect(names(await perceive())).toEqual(["Plain popup"]);
  });

  it("is offered again once the modal is gone", async () => {
    await page.setContent(
      `<div style="height:2000px"></div><button>Far</button><dialog id="d"><button>Ok</button></dialog>`,
    );
    await page.evaluate("document.getElementById('d').showModal()");
    expect(names(await perceive())).toEqual(["Ok"]);
    await page.evaluate("document.getElementById('d').close()");
    expect(names(await perceive())).toEqual(["Far"]);
  });
});

describe("script-only clickables", () => {
  it("finds sortable table headers and pointer elements with their own text", async () => {
    await page.setContent(`
      <table class="tablesorter"><thead><tr><th>Last Name</th><th>First Name</th></tr></thead>
        <tbody><tr><td>Smith</td><td>John</td></tr></tbody></table>
      <table><thead><tr><th aria-sort="none">Due</th><th>Plain</th></tr></thead></table>
      <div class="tile" style="cursor:pointer">Open tile</div>`);
    const cands = await perceive();
    expect(names(cands)).toEqual(["Last Name", "First Name", "Due", "Open tile"]);
    expect(cands.every((c) => c.role === "generic" && c.actions[0] === "click")).toBe(true);
    for (const c of cands) expect(await page.locator(c.locator).count()).toBe(1);
  });

  it("adds no duplicates for links, buttons and their children, nor for inherited pointers", async () => {
    await page.setContent(`
      <a href="#a" style="cursor:pointer"><span>Inside link</span></a>
      <button><span>Inside button</span></button>
      <div style="cursor:pointer"><a href="#b">Wrapped link</a></div>
      <div style="cursor:pointer"><div>Card text</div></div>
      <p style="cursor:pointer">Paragraph</p>
      <div style="cursor:pointer">${"long text ".repeat(20)}</div>
      <div>Plain text</div>`);
    expect(names(await perceive())).toEqual([
      "Inside link",
      "Inside button",
      "Wrapped link",
      "Card text",
    ]);
  });
});

describe("press metadata", () => {
  it("reports the submit controls of a text field's form and its landmark", async () => {
    await page.setContent(`
      <nav><a href="#x">Nav link</a></nav>
      <form><input aria-label="Card number" /><button>Pay now</button><button type="button">Help</button>
        <input type="submit" value="Save" /><button aria-label=""></button></form>
      <input aria-label="Loose field" />`);
    const cands = await perceive();
    const card = cands.find((c) => c.name === "Card number");
    expect(card?.form?.submits).toEqual(["Pay now", "Save", ""]);
    expect(card?.landmark).toBe("form");
    expect(cands.find((c) => c.name === "Loose field")?.form).toBeUndefined();
    expect(cands.find((c) => c.name === "Nav link")?.landmark).toBe("navigation");
  });
});
