import { describe, expect, it } from "vitest";
import { NavigationGraph } from "../graph/NavigationGraph.js";
import { edge, fp } from "../testing/builders.js";
import { RoutePlanner } from "./RoutePlanner.js";
import { isStableUrl, shortcutsIn } from "./shortcuts.js";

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

describe("shortcutsIn", () => {
  const PRODUCTS = { state: fp("products"), url: "http://shop.test/products" };
  const DETAIL = { state: fp("detail"), url: "http://shop.test/p/1" };
  const slow = (from: string, to: string) => {
    const step = edge(from, to);
    return { ...step, cost: { ...step.cost, medianDurationMs: 4000 } };
  };
  const shop = () => {
    const graph = new NavigationGraph();
    graph.set(slow("home", "products"), []);
    graph.set(slow("products", "detail"), []);
    return graph;
  };

  it("lead to every other state of the origin whose address is stable and its own", () => {
    const leaving = shortcutsIn(shop(), [
      PRODUCTS,
      { state: fp("home"), url: "http://shop.test/" },
      { state: fp("secret"), url: "http://shop.test/p?token=abc" },
      { state: fp("y", "http://other.test"), url: "http://other.test/y" },
      { state: fp("sign-in"), url: "http://shop.test/account" },
      { state: fp("account"), url: "http://shop.test/account" },
    ]);
    expect(leaving(fp("home"))).toMatchObject([
      { from: fp("home"), to: fp("products"), action: { kind: "goto", url: PRODUCTS.url } },
    ]);
  });

  it("do not leave a page nobody knows", () => {
    expect(shortcutsIn(shop(), [PRODUCTS])(fp("news"))).toEqual([]);
  });

  it("are used where they are cheaper, but not in place of one that was tried", () => {
    const graph = shop();
    const planner = () => new RoutePlanner(graph, {}, shortcutsIn(graph, [DETAIL]));
    const [direct, ...more] = planner().planTo(fp("home"), fp("detail"))?.steps ?? [];
    expect(direct?.action).toEqual({ kind: "goto", url: DETAIL.url });
    expect(more).toEqual([]);
    if (!direct) throw new Error("no way");
    graph.set({ ...direct, cost: { medianDurationMs: 1500, successRate: 0.0001 } }, []);
    const onFoot = planner().planTo(fp("home"), fp("detail"));
    expect(onFoot?.steps.map((step) => step.action.kind)).toEqual(["click", "click"]);
  });
});
