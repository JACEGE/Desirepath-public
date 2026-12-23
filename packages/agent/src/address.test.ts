import { describe, expect, it } from "vitest";
import { isWrongPage, openable } from "./address.js";
import type { Observation } from "./StateObserver.js";

const HERE = "https://shop.example/en/start";

describe("openable", () => {
  it("resolves addresses of the site, with or without its host", () => {
    const url = "https://shop.example/help";
    for (const address of ["/help", url, "shop.example/help"]) {
      expect(openable(address, HERE, [])).toEqual({ url });
    }
  });

  it("leaves the site only to where the page links", () => {
    const address = "https://docs.example/a";
    expect(openable(address, HERE, [])).toHaveProperty("refused");
    expect(openable(address, HERE, ["https://docs.example"])).toEqual({ url: address });
  });

  it.each([
    "/logout",
    "/user/sign-out",
    "/items/3/delete",
    "/cart?add=5",
    "/cart/%61dd/5",
    "/do?action=buy%20now",
    "/list/%user%",
    "/reset?token=abc",
    "javascript:alert(1)",
    "file:///etc/passwd",
  ])("refuses %s", (address) => {
    expect(openable(address, HERE, [])).toHaveProperty("refused");
  });
});

describe("isWrongPage", () => {
  const page = { url: HERE, title: "Help", text: "How to", digest: "d" };
  const at = (over: Partial<Observation>): Observation => ({
    candidates: [],
    state: { version: 1, origin: "https://shop.example", hash: "h" },
    url: HERE,
    page,
    ...over,
  });

  it("tells error pages, other sites and empty pages from a real one", () => {
    expect(isWrongPage(at({}), HERE)).toBe(false);
    expect(isWrongPage(at({ page: { ...page, status: 404 } }), HERE)).toBe(true);
    expect(isWrongPage(at({ page: { ...page, title: "Page not found" } }), HERE)).toBe(true);
    expect(isWrongPage(at({ page: { ...page, text: "" } }), HERE)).toBe(true);
    expect(isWrongPage(at({ url: "https://other.example/" }), HERE)).toBe(true);
  });
});
