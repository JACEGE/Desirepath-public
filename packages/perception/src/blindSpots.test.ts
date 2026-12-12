import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { DomPerceiver } from "./DomPerceiver.js";
import { blindRegions, probeBlindSpots } from "./blindSpots.js";

let browser: Browser;
let page: Page;
beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
});
afterAll(async () => browser.close());

const signal = new AbortController().signal;

async function spotsOf(html: string) {
  await page.setContent(html);
  const dom = await new DomPerceiver().perceive(page, signal);
  const spots = await probeBlindSpots(page);
  return { spots, regions: blindRegions(spots, dom) };
}

describe("blind spots", () => {
  it("finds nothing on a plain DOM page", async () => {
    const { spots } = await spotsOf(`<h1>Hi</h1><button>Ok</button><a href="#x">Link</a>`);
    expect(spots).toEqual([]);
  });

  it("flags frames, canvases, pointer-only divs and closed shadow hosts", async () => {
    const { spots, regions } = await spotsOf(`
      <iframe src="about:blank" style="display:block;width:200px;height:80px"></iframe>
      <canvas width="120" height="60" style="display:block"></canvas>
      <div id="tile" style="cursor:pointer;width:100px;height:40px"><span>icon</span></div>
      <x-widget style="display:block;width:100px;height:40px"></x-widget>
      <script>document.getElementById("tile").addEventListener("click", () => 0);
      customElements.define("x-widget", class extends HTMLElement {
        constructor() { super(); this.attachShadow({ mode: "closed" }).innerHTML = "<button>Hidden</button>"; }
      });</script>`);
    expect(spots.map((s) => s.kind).sort()).toEqual(["canvas", "component", "frame", "pointer"]);
    // The pointer tile has its own short text, so DOM perception offers it and it is no blind region.
    expect(regions).toHaveLength(3);
  });

  it("treats a pointer row that wraps a real DOM candidate as covered", async () => {
    const { spots, regions } = await spotsOf(
      `<div style="cursor:pointer;width:200px;height:40px"><a href="#a">Open</a></div>`,
    );
    expect(spots).toHaveLength(1);
    expect(regions).toEqual([]);
  });
});
