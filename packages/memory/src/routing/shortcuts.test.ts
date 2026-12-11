import { describe, expect, it } from "vitest";
import { NavigationGraph } from "../graph/NavigationGraph.js";
import { edge, fp } from "../testing/builders.js";
import { RoutePlanner } from "./RoutePlanner.js";
import { deriveShortcuts, dropAmbiguousUrls, isStableUrl } from "./shortcuts.js";

describe("isStableUrl", () => {
  it.each([
    "https://shop.test/orders",
    "https://shop.test/products?page=2&sort=price",
    "https://shop.test/blog/my-very-long-article-title-here",
    "https://shop.test/#/account",
  ])("accepts %s", (u) => expect(isStableUrl(u)).toBe(true));

  it.each([
    "https://shop.test/cb?token=abc",
    "https://shop.test/x?SessionId=1",
    "https://shop.test/x?sid=1",
    "https://shop.test/verify?code=123456",
    "https://shop.test/oauth?state=xyz&nonce=1",
    "https://shop.test/dl?sig=ab",
    "https://shop.test/order/550e8400-e29b-41d4-a716-446655440000",
    "https://shop.test/r/0123456789abcdef0123",
    "https://shop.test/s/dGhpc0lzQUJhc2U2NHRva2Vu1",
    "https://shop.test/x?ref=0123456789abcdef",
    "https://shop.test/#access_token=abc",
    "https://user:pw@shop.test/",
    "not a url",
  ])("rejects %s", (u) => expect(isStableUrl(u)).toBe(false));
});

describe("deriveShortcuts", () => {
  const g = new NavigationGraph();
  g.upsert(edge("home", "products"));
  g.upsert(edge("products", "detail"));
  g.upsert(edge("other", "elsewhere"));
  g.set(
    { ...edge("x", "y"), from: fp("x", "http://other.test"), to: fp("y", "http://other.test") },
    [],
  );

  it("adds goto edges from every same-origin state to stable URLs only", () => {
    const out = deriveShortcuts(g, [
      { state: fp("products"), url: "http://shop.test/products" },
      { state: fp("detail"), url: "http://shop.test/p?token=abc" },
    ]);
    const sources = out.map((t) => t.from.hash).sort();
    expect(sources).toEqual(["detail", "elsewhere", "home", "other"]);
    expect(out.every((t) => t.to.hash === "products" && t.action.kind === "goto")).toBe(true);
    expect(out.every((t) => t.from.origin === "http://shop.test")).toBe(true);
  });

  it("lets the planner use them and skips existing edges", () => {
    const shortcuts = deriveShortcuts(g, [{ state: fp("detail"), url: "http://shop.test/p/1" }]);
    const g2 = new NavigationGraph();
    for (const t of g.allTransitions())
      g2.set({ ...t, cost: { ...t.cost, medianDurationMs: 9000 } }, []);
    for (const t of shortcuts) g2.upsert(t);
    const route = new RoutePlanner(g2).planTo(fp("home"), fp("detail"));
    expect(route?.steps).toHaveLength(1);
    expect(route?.steps[0]?.action.kind).toBe("goto");
    expect(deriveShortcuts(g2, [{ state: fp("detail"), url: "http://shop.test/p/1" }])).toEqual([]);
  });
});

describe("dropAmbiguousUrls", () => {
  it("drops URLs shared by several states (login form and dashboard on one page)", () => {
    const a = { state: fp("a"), url: "http://shop.test/login" };
    const b = { state: fp("b"), url: "http://shop.test/login" };
    const c = { state: fp("c"), url: "http://shop.test/orders" };
    expect(dropAmbiguousUrls([a, b, c])).toEqual([c]);
  });
});
