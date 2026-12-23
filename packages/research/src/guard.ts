import type { BrowserContext, Request, Route } from "playwright";

/**
 * Research only reads. The agent's irreversible gate covers buying and ordering; this guard also
 * stops carts, logins and accounts, in the page (clicks, forms) and on the network.
 */
const FORBIDDEN_LABEL = String.raw`add to (cart|basket|bag)|in den (warenkorb|einkaufswagen)|buy( now| it now)?$|(jetzt )?kaufen|check ?out|zur kasse|log ?in|sign ?(in|up)|anmelden|einloggen|registrieren|register|place order|bestellen|paypal`;

const CLICK_GUARD = `(() => {
  const forbidden = new RegExp(${JSON.stringify(FORBIDDEN_LABEL)}, "i");
  const stop = (event) => { event.preventDefault(); event.stopImmediatePropagation(); };
  addEventListener("click", (event) => {
    const el = event.target instanceof Element
      ? event.target.closest("a, button, input[type=submit], input[type=button], input[type=image], [role=button]")
      : null;
    if (!el) return;
    const label = [el.innerText, el.value, el.getAttribute("aria-label"), el.title]
      .find((t) => typeof t === "string" && t.trim() !== "") || "";
    if (label.length <= 60 && forbidden.test(label.trim())) stop(event);
  }, true);
  addEventListener("submit", (event) => {
    const form = event.target;
    const action = form.getAttribute("action") || "";
    if (form.querySelector("input[type=password]") || /cart|warenkorb|checkout|login|signin|order/i.test(action)) stop(event);
  }, true);
})()`;

const ADD_TO_CART_URL = /[?&]add[-_]to[-_]cart=|\/cart\/add/i;
const WRITE_PATH = /cart|warenkorb|basket|checkout|kasse|login|signin|register|account|order/i;

export function isForbiddenRequest(method: string, url: string): boolean {
  if (ADD_TO_CART_URL.test(url)) return true;
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;
  return WRITE_PATH.test(new URL(url).pathname);
}

/** Playwright has no frame yet for the first request of a new window, which is always a page load. */
export function isPageLoad(request: Pick<Request, "isNavigationRequest" | "frame">): boolean {
  if (!request.isNavigationRequest()) return false;
  try {
    return request.frame().parentFrame() === null;
  } catch {
    return true;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Installs the guard and keeps at least `pauseMs` between two page loads. */
export async function guardContext(context: BrowserContext, pauseMs: number): Promise<void> {
  let lastLoad = 0;
  await context.addInitScript({ content: CLICK_GUARD });
  await context.route("**/*", async (route: Route) => {
    const request = route.request();
    if (isForbiddenRequest(request.method(), request.url())) return route.abort();
    if (isPageLoad(request)) {
      const wait = lastLoad + pauseMs - Date.now();
      lastLoad = Date.now() + Math.max(0, wait);
      if (wait > 0) await sleep(wait);
    }
    return route.continue();
  });
}
