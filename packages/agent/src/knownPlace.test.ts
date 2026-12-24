import { describe, expect, it } from "vitest";
import type { Candidate } from "@desirepath/core";
import { ENTER_FRAME } from "@desirepath/perception";
import { hashPath, hashRows } from "./knownPlace.js";
import { ValueMask } from "./script/ValueMask.js";

const button = (id: string, text: string, more: Partial<Candidate> = {}): Candidate => ({
  id,
  role: "button",
  name: "Add",
  actions: ["click"],
  box: { x: 0, y: 0, w: 1, h: 1 },
  source: "dom",
  locator: `role=button >> nth=${id}`,
  row: { text, nth: 0 },
  ...more,
});
const hashOf = (...candidates: Candidate[]) => hashRows(candidates).map((c) => c.rowHash);

describe("hashRows", () => {
  it("keeps apart what a row says and what it says without its numbers", () => {
    const [coffee] = hashOf(button("1", "Coffee, 8.99 euros"));
    const [dearer] = hashOf(button("1", "Coffee, 1,012.50 euros"));
    const [tea] = hashOf(button("1", "Tea, 8.99 euros"));
    expect(coffee?.read).not.toBe(dearer?.read);
    expect(coffee?.unnumbered).toBe(dearer?.unnumbered);
    expect(coffee?.unnumbered).not.toBe(tea?.unnumbered);
    expect(JSON.stringify(coffee)).not.toContain("Coffee");
  });

  it("knows the digits of other scripts", () => {
    const [arabic, later] = [hashOf(button("1", "قهوة ٥٠٠")), hashOf(button("1", "قهوة ٢٥٠"))];
    expect(arabic[0]?.unnumbered).toBe(later[0]?.unnumbered);
    expect(arabic[0]?.read).not.toBe(later[0]?.read);
  });

  it("leaves out a hash that fits two equal controls of the page", () => {
    const [big, small, tea] = hashOf(
      button("1", "Coffee 500 g"),
      button("2", "Coffee 250 g"),
      button("3", "Tea"),
    );
    expect(big).toEqual({ read: expect.any(String) });
    expect(small).toEqual({ read: expect.any(String) });
    expect(tea).toEqual({ read: expect.any(String), unnumbered: expect.any(String) });
    expect(hashOf(button("1", "Summer sale"), button("2", "Summer sale"))).toEqual([{}, {}]);
  });

  it("tells two controls of one row apart by their order", () => {
    const [first, second] = hashOf(
      button("1", "Ben"),
      button("2", "Ben", { row: { text: "Ben", nth: 1 } }),
    );
    expect(first?.read).toBeDefined();
    expect(second?.read).toBeDefined();
    expect(first?.read).not.toBe(second?.read);
  });

  it("does not count controls of another name or in another frame as equal", () => {
    const inFrame = { locator: `iframe[name="a"]${ENTER_FRAME}role=button` };
    const hashes = hashOf(
      button("1", "Ben"),
      button("2", "Ben", { name: "Remove" }),
      button("3", "Ben", inFrame),
    );
    for (const hash of hashes) expect(hash?.read).toBeDefined();
  });

  it("leaves a control without a row as it is", () => {
    const alone = button("1", "", { row: undefined });
    expect(hashRows([alone])).toEqual([alone]);
  });
});

describe("hashPath", () => {
  const none = undefined;

  it("tells addresses apart by their path, its numbers included, not by what follows it", () => {
    const item = hashPath("https://shop.test/item/12", none);
    expect(hashPath("https://shop.test/item/12?from=mail#reviews", none)).toBe(item);
    expect(hashPath("https://shop.test/item/34", none)).not.toBe(item);
  });

  it("takes the route of a single-page app for a path", () => {
    const item = hashPath("https://shop.test/app#/item/12", none);
    expect(hashPath("https://shop.test/app#/item/12?tab=2", none)).toBe(item);
    expect(hashPath("https://shop.test/app#/item/34", none)).not.toBe(item);
  });

  it("is the same for two users whose own values stand in the path", () => {
    const of = (user: string) =>
      hashPath(`https://shop.test/users/${user}/cart`, new ValueMask({ user }));
    expect(of("ada.byron")).toBe(of("grace_hopper"));
  });
});
