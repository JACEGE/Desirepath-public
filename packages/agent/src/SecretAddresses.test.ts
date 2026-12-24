import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import type { CDPSession, ElementHandle, Page } from "playwright";
import { DomPerceiver } from "@desirepath/perception";
import { Executor, type ExecStep } from "./Executor.js";
import { SecretAddresses } from "./SecretAddresses.js";
import { StartPage } from "./StartPage.js";
import { type Harness, startHarness } from "./testing/harness.js";

const SECRET = "hunter 22!";
const PASSWORD = "input[type=password]";
const CONTINUE: ExecStep = { kind: "click", locator: "button" };
const ENTER_FRAME = "iframe >> internal:control=enter-frame >> ";
let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h.close());

type Opened = { field?: string; value?: string; timeoutMs?: number };

async function open(query: string, { field = PASSWORD, value = SECRET, ...more }: Opened = {}) {
  const page = await h.newPage();
  const before = h.server.requests.length;
  const logger = { warn: vi.fn() };
  const start = new StartPage(page);
  await start.remember();
  const secrets = new SecretAddresses(start, logger);
  const executor = new Executor(page, undefined, undefined, secrets);
  const act = (step: ExecStep, signal = new AbortController().signal) =>
    executor.execute(step, { signal, timeoutMs: more.timeoutMs ?? 5000 });
  await page.goto(`${h.server.baseUrl}/late-sign-in.html?${query}`);
  expect(await act({ kind: "fill", locator: field, value })).toMatchObject({ ok: true });
  const sent = () => h.server.requests.slice(before).map((line) => decodeURIComponent(line));
  const isLeaked = () => sent().some((line) => line.replaceAll("+", " ").includes(value));
  return { page, act, start, logger, sent, isLeaked };
}

async function perceived(page: Page): Promise<ExecStep> {
  const seen = await new DomPerceiver().perceive(page, new AbortController().signal);
  const { id = "", locator = "" } = seen.find((c) => c.name === "Continue") ?? {};
  return { kind: "click", locator, elementId: id };
}

const heading = (page: Page) => page.locator("h1").innerText();
const settled = (page: Page) => page.waitForLoadState("networkidle");

describe("a secret the browser would put into the address", () => {
  it.each<[string, string, Opened?, ExecStep?]>([
    ["a password", "form=plain"],
    ["a password in a form whose method is misspelt", "form=spaced"],
    ["a password shown as text", "form=shown", { field: "input" }],
    ["a card number the page groups", "form=card", { field: "input", value: "4111111111111111" }],
    ["a card code, by the name of its field", "form=code", { field: "input", value: "123" }],
    ["a field of the page's own making", "form=element", { field: "input" }],
    ["a form that a script sends", "form=submit"],
    ["a form that is sent a moment after the click", "form=later"],
    ["a form whose event is stopped on its way", "form=stopped"],
    [
      "a form in a frame",
      "form=frame",
      { field: `${ENTER_FRAME}${PASSWORD}` },
      { kind: "click", locator: `${ENTER_FRAME}button` },
    ],
  ])(
    "is taken out, and the page goes on: %s",
    async (_what, query, opened, press = CONTINUE) => {
      const { page, act, sent, isLeaked, logger } = await open(query, opened);
      expect(await act(press)).toMatchObject({ ok: true });
      await expect.poll(() => sent().at(-1)).toMatch(/(password|card|cvc)=($|&)/);
      await settled(page);
      expect([isLeaked(), page.url().includes("hunter")]).toEqual([false, false]);
      expect(JSON.stringify(logger.warn.mock.calls)).not.toContain("hunter");
      expect(logger.warn).toHaveBeenCalledTimes(1);
    },
    30_000,
  );

  it("stays out of an address the page itself writes, whatever it calls the secret", async () => {
    const { page, sent, isLeaked } = await open("form=plain");
    await page.evaluate("location.href = `?pw=${document.querySelector('[type=password]').value}`");
    await expect.poll(() => sent().at(-1)).toMatch(/\?pw=$/);
    expect(isLeaked()).toBe(false);
  }, 30_000);

  it("stays out of the address of a post, whose body is sent", async () => {
    const { page, act, sent, isLeaked } = await open("form=echo");
    const posted = page.waitForRequest((request) => request.url().endsWith("password="));
    await act(CONTINUE);
    expect((await posted).postData()).toContain("password=hunter");
    await expect.poll(() => sent().at(-1)).toMatch(/^POST .*\?password=$/);
    expect(isLeaked()).toBe(false);
  }, 30_000);

  it("stays out of the address when Enter sends the form", async () => {
    const { act, sent, isLeaked } = await open("form=plain");
    expect(await act({ kind: "press", locator: PASSWORD })).toMatchObject({ ok: true });
    await expect.poll(() => sent().at(-1)).toMatch(/password=$/);
    expect(isLeaked()).toBe(false);
  }, 30_000);
});

describe("what is sent as before", () => {
  it.each(["post", "buttonPost"])(
    "a post, with the password in it and without a wait (%s)",
    async (form) => {
      const { page, act, isLeaked } = await open(`form=${form}`);
      const posted = page.waitForRequest((request) => request.method() === "POST");
      expect((await act(CONTINUE)).durationMs).toBeLessThan(1000);
      expect((await posted).postData()).toContain("hunter");
      expect(isLeaked()).toBe(false);
    },
    30_000,
  );

  it("an address with an empty field, after nothing was typed into it", async () => {
    const { page, sent, logger } = await open("form=plain", { value: "" });
    await page.locator("button").click();
    await expect.poll(() => heading(page)).toBe("Sign in again");
    expect(sent().at(-1)).toMatch(/password=$/);
    expect(logger.warn).not.toHaveBeenCalled();
  }, 30_000);

  it.each<[string, string, string]>([
    ["a password field without a name", "form=nameless", PASSWORD],
    ["a field that loses its name on the way", "form=renamed", PASSWORD],
    ["a search that calls itself a code against autofill", "form=search", "input"],
  ])(
    "a form without a secret in its address: %s",
    async (_what, query, field) => {
      const { page, act, sent, logger } = await open(query, { field });
      const done = await act(CONTINUE);
      expect(done).toMatchObject({ ok: true });
      await settled(page);
      expect(sent().at(-1)).not.toContain("form=");
      expect(logger.warn).not.toHaveBeenCalled();
      expect(done.durationMs).toBeLessThan(1000);
    },
    30_000,
  );

  it("an address that holds a short secret under another name", async () => {
    const { page, sent } = await open("form=code", { field: "input", value: "123" });
    await page.evaluate("location.href = '/late-sign-in.html?page=123&cvc=123'");
    await expect.poll(() => sent().at(-1)).toMatch(/\?page=123&cvc=$/);
  }, 30_000);

  it("an address that cannot be read, also when the browser is gone meanwhile", async () => {
    const send = vi.fn(async (method: string) => {
      if (method === "Fetch.continueRequest") throw new Error("the page was closed");
    });
    const session = Object.assign(new EventEmitter(), { send }) as unknown as CDPSession;
    const field = { evaluate: async () => "password" } as unknown as ElementHandle;
    const secrets = new SecretAddresses({ session }, { warn: vi.fn() });
    await secrets.keepOut(field, SECRET);
    await secrets.keepOut(field, "another one");
    expect(send).toHaveBeenCalledTimes(1);
    const paused = { requestId: "1", request: { url: "http://[bad" } };
    (session as unknown as EventEmitter).emit("Fetch.requestPaused", paused);
    expect(send).toHaveBeenLastCalledWith("Fetch.continueRequest", { requestId: "1" });
  });

  it("everything, once the run is over", async () => {
    const { page, start, sent } = await open("form=plain");
    await start.forget();
    await page.locator("button").click();
    await expect.poll(() => sent().at(-1)).toMatch(/password=hunter/);
  }, 30_000);
});

describe("a form is pressed once", () => {
  it("also when the page sends the order itself and lets the browser go on", async () => {
    const { page, act, sent } = await open("form=order");
    expect(await act(CONTINUE)).toMatchObject({ ok: true });
    await expect.poll(() => heading(page)).toBe("Sign in again");
    expect(sent().filter((line) => line === "POST /api/orders")).toHaveLength(1);
  }, 30_000);

  it.each([
    ["when the page takes its time", "form=slow", "Welcome back"],
    ["when its address is a script", "form=script", "Welcome back"],
    ["when the button's address is a script", "form=buttonScript", "Welcome back"],
    ["when the page shows the next screen", "form=next", "Plans"],
  ])(
    "%s",
    async (_what, query, last) => {
      const { page, act } = await open(query);
      const done = await act(CONTINUE);
      expect(done).toMatchObject({ ok: true });
      expect(done.durationMs).toBeLessThan(1000);
      await expect.poll(() => heading(page)).toBe(last);
      await page.waitForTimeout(500);
      expect(await page.evaluate("window.__sent")).toBe(1);
    },
    30_000,
  );
});

describe("a form whose script comes late", () => {
  const press: ExecStep = { kind: "press", locator: PASSWORD };
  it.each<[string, string, ExecStep]>([
    ["plain", "form=plain", CONTINUE],
    ["with a counter that writes on every click", "form=plain&beacon", CONTINUE],
    ["sent with Enter", "form=plain", press],
    ["in a shadow root", "form=shadow", CONTINUE],
    ["heard at the button", "form=button", CONTINUE],
    ["heard around the form", "form=around", CONTINUE],
    ["heard at the document, marked as taken", "form=marked", CONTINUE],
  ])(
    "is waited for, not longer than it takes: %s",
    async (_what, query, step) => {
      const { page, act, isLeaked } = await open(`${query}&late=600`);
      const done = await act(step);
      expect(done).toMatchObject({ ok: true });
      expect(done.durationMs).toBeLessThan(1400);
      expect([await heading(page), isLeaked()]).toEqual(["Welcome back", false]);
      expect(await page.evaluate("'__desirepathPressed' in window")).toBe(false);
    },
    30_000,
  );

  it("is found again when its script draws it anew", async () => {
    const { page, act, isLeaked } = await open("form=redrawn&late=600");
    const done = await act(await perceived(page));
    expect(done).toMatchObject({ ok: true });
    expect(done.durationMs).toBeLessThan(1400);
    expect([await heading(page), isLeaked()]).toEqual(["Welcome back", false]);
  }, 30_000);

  it("is not waited for in a frame, and nothing is left there", async () => {
    const { page, act } = await open("form=frame&late=0", { field: `${ENTER_FRAME}${PASSWORD}` });
    const done = await act({ kind: "click", locator: `${ENTER_FRAME}button` });
    expect(done.durationMs).toBeLessThan(1400);
    const [, frame] = page.frames();
    expect(await frame?.evaluate("'__desirepathPressed' in window")).toBe(false);
  }, 30_000);

  it("is waited for 1.5 s when only the window hears it", async () => {
    const { page, act } = await open("form=window&late=0");
    expect((await act(CONTINUE)).durationMs).toBeGreaterThan(1400);
    expect(await heading(page)).toBe("Welcome back");
  }, 30_000);

  it("holds up no other control of the form", async () => {
    const { act } = await open("form=remember");
    const done = await act({ kind: "click", locator: "input[type=checkbox]" });
    expect(done.durationMs).toBeLessThan(1000);
  }, 30_000);

  it("is not pressed any more once the step was stopped", async () => {
    const { page, act } = await open("form=plain");
    const step = await perceived(page);
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 200);
    expect(await act(step, stop.signal)).toMatchObject({ ok: false });
    await page.waitForTimeout(600);
    expect(page.url()).toContain("form=plain");
  }, 30_000);

  it("takes no longer than the step may take, and leaves nothing on the page", async () => {
    const { page, act } = await open("form=plain", { timeoutMs: 1200 });
    await page.evaluate("document.querySelector('button').disabled = true");
    expect(await act(CONTINUE)).toMatchObject({ ok: false });
    await page.evaluate("document.querySelector('button').disabled = false");
    await page.waitForTimeout(800);
    expect(page.url()).toContain("form=plain");
    expect(await page.evaluate("'__desirepathPressed' in window")).toBe(false);
  }, 30_000);
});
