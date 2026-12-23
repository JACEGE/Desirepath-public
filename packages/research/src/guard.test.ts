import { describe, expect, it } from "vitest";
import { isForbiddenRequest, isPageLoad } from "./guard.js";

describe("research guard", () => {
  it("treats the first request of a new window as a page load", () => {
    const frame = () => {
      throw new Error("Frame for this navigation request is not available");
    };
    expect(isPageLoad({ isNavigationRequest: () => true, frame })).toBe(true);
    expect(isPageLoad({ isNavigationRequest: () => false, frame })).toBe(false);
  });

  it("stops cart and login writes, not searches", () => {
    expect(isForbiddenRequest("POST", "https://shop.example/cart/items")).toBe(true);
    expect(isForbiddenRequest("GET", "https://shop.example/?add-to-cart=5")).toBe(true);
    expect(isForbiddenRequest("POST", "https://shop.example/search")).toBe(false);
  });
});
