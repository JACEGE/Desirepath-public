import { describe, expect, it } from "vitest";
import { ValueMask } from "./ValueMask.js";

const mask = new ValueMask({
  email: "me+x@example.com",
  card: "4242424242424242",
  pin: "12",
  empty: "",
});

describe("ValueMask", () => {
  it("hides a value in any case, spacing and encoding", () => {
    expect(mask.text("Hi ME+X@EXAMPLE.COM, card 4242 4242-4242 4242")).toBe(
      "Hi $email, card $card",
    );
    expect(mask.text("/next?mail=me%2Bx%40example.com&a=1")).toBe("/next?mail=$email&a=1");
  });

  it("takes short values only as whole words", () => {
    expect(mask.text("PIN 12, order 3120")).toBe("PIN $pin, order 3120");
  });

  it("hides parts of a value in a field", () => {
    expect(mask.field("4242 4242 4242 4242")).toBe("$card");
    expect(mask.field("me+x@exam")).toContain("a part of $email");
    expect(mask.field("4")).toContain("a part of $card");
    expect(mask.field("Berlin")).toBe("Berlin");
    expect(mask.field("")).toBe("");
  });

  it("takes any printable character in a value, short or long", () => {
    const signs = [..."!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~ äß€"];
    for (const sign of signs) {
      for (const value of [`a${sign}1`, `s3cret${sign}pass`]) {
        expect(new ValueMask({ pw: value }).text(`x ${value} y`)).toBe("x $pw y");
      }
    }
  });
});
