import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { NetworkWatch } from "./NetworkWatch.js";
import { markContent, waitForContent } from "./routeSettle.js";
import { type Harness, startHarness } from "./testing/harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

const PAGE = `<nav id="menu">All rooms</nav>
<section id="old">Blue room</section>
<section id="new" hidden>Red room</section>`;
const signal = new AbortController().signal;
const at = (id: string) => `document.getElementById("${id}")`;
const OTHER_VIEW = `${at("old")}.hidden = true; ${at("new")}.hidden = false`;

/** Changes the page and its address. The time for rendering never runs out: only the page can end the wait. */
async function after(change: string, { loading = false } = {}): Promise<"there" | "waiting"> {
  const page = await h.newPage();
  await page.setContent(PAGE);
  await markContent(page);
  await page.evaluate(change);
  const network = {
    loading,
    freeze: () => undefined,
    loaded: () => new Promise(() => undefined),
  } as unknown as NetworkWatch;
  const options = { quietMs: 10, maxQuietMs: 100 };
  const limits = { signal, timeoutMs: 400 };
  return waitForContent({ page, options, network, urlBefore: "" }, limits).then(
    () => "there",
    () => "waiting",
  );
}

describe("another view of a page", () => {
  it("is there once it is shown, whether it is new or was only hidden", async () => {
    expect(await after(OTHER_VIEW)).toBe("there");
    expect(await after(`${at("old")}.textContent = "Green room"`)).toBe("there");
  });

  it("is not there while the page only hides something", async () => {
    expect(await after(`${at("menu")}.hidden = true`)).toBe("waiting");
  });

  it("is waited for while something is still on its way, whatever the page shows meanwhile", async () => {
    expect(await after(OTHER_VIEW, { loading: true })).toBe("waiting");
  });
});
