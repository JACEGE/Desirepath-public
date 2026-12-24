import { describe, expect, it } from "vitest";
import { cand } from "../testing/builders.js";
import { fingerprintState } from "./fingerprintState.js";
import { normalizeName } from "./normalizeName.js";

const base = [cand("button", "Cart (3)"), cand("link", "Home"), cand("textbox", "Email", ["fill"])];

describe("normalizeName", () => {
  it("replaces digits, collapses whitespace, trims, lower-cases", () => {
    expect(normalizeName("  Cart   (12)\n items ")).toBe("cart (#) items");
  });
});

describe("fingerprintState", () => {
  it("is stable when only numbers change", () => {
    const a = fingerprintState("http://x.test/cart?id=1", base);
    const b = fingerprintState("http://x.test/cart?id=2", [
      cand("button", "Cart (17)"),
      ...base.slice(1),
    ]);
    expect(b).toEqual(a);
  });

  it("ignores a name that was derived from the text around a field", () => {
    const field = (name: string) => ({ ...cand("combobox", name), nameFrom: "choice" as const });
    const hash = (name: string) => fingerprintState("http://x.test", [field(name)]).hash;
    expect(hash("Ada")).toBe(hash("Tom"));
    expect(fingerprintState("http://x.test", [cand("combobox", "")]).hash).toBe(hash("Ada"));
  });

  it("ignores candidate order, ids, locators and boxes", () => {
    const shuffled = [...base]
      .reverse()
      .map((c, i) => ({ ...c, id: `z${i}`, box: { x: 9, y: 9, w: 1, h: 1 } }));
    expect(fingerprintState("http://x.test", shuffled)).toEqual(
      fingerprintState("http://x.test", base),
    );
  });

  it("changes when a modal adds candidates", () => {
    const withModal = [...base, cand("button", "Accept cookies"), cand("button", "Close dialog")];
    expect(fingerprintState("http://x.test", withModal).hash).not.toBe(
      fingerprintState("http://x.test", base).hash,
    );
  });

  it("distinguishes role and actions", () => {
    const a = fingerprintState("http://x.test", [cand("button", "Go")]);
    expect(fingerprintState("http://x.test", [cand("link", "Go")]).hash).not.toBe(a.hash);
    expect(
      fingerprintState("http://x.test", [cand("button", "Go", ["click", "select"])]).hash,
    ).not.toBe(a.hash);
  });

  it("keeps duplicates as a multiset", () => {
    expect(
      fingerprintState("http://x.test", [cand("link", "A"), cand("link", "A", ["click"], "2")])
        .hash,
    ).not.toBe(fingerprintState("http://x.test", [cand("link", "A")]).hash);
  });

  it("origin is scheme+host+port without path, version 2", () => {
    const f = fingerprintState("https://x.test:8443/a/b?q=1#h", base);
    expect(f.origin).toBe("https://x.test:8443");
    expect(f.version).toBe(2);
    expect(f.hash).toMatch(/^[0-9a-f]{24}$/);
    expect(fingerprintState("https://x.test:8443", base)).toEqual(f);
  });
});
