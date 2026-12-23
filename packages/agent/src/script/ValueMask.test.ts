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

  it("hides a value that is only partly encoded, written without accents, or with its outer signs", () => {
    const more = new ValueMask({
      email: "me+x@example.com",
      name: "José Müller",
      pw: "!!s3cret!!??!!x!",
    });
    expect(more.text("?m=me+x%40example.com&n=jos%C3%A9-m%C3%BCller")).toBe("?m=$email&n=$name");
    expect(more.text("/jose-muller and Jose\u0301 Mu\u0308ller")).toBe("/$name and $name");
    expect(more.text("is !!s3cret!!??!!x! ok")).toBe("is $pw ok");
  });

  it("hides the beginning of a value where a long text was cut off", () => {
    const long = `${"word ".repeat(12)}contact me+x@exam`;
    expect(mask.text(long)).toMatch(/contact \$email$/);
    expect(mask.text("contact me+x@exam")).toBe("contact me+x@exam");
  });

  it("leaves one or two characters alone unless the variable is a secret by its name", () => {
    const short = new ValueMask({ guests: "2", country: "DE", pin: "7", cvc: "12" });
    expect(short.text("2 rooms, casa de 7, 12")).toBe("2 rooms, casa de $pin, $cvc");
    expect(short.field("2")).not.toBe("2");
  });

  it("keeps names it has put in, and turns them back into values", () => {
    const own = new ValueMask({ name: "Name", email: "a@b.cd", user: "email" }, (n) => `%${n}%`);
    const shown = own.text("Name's mail a@b.cd, email");
    expect(shown).toBe("%name%'s mail %email%, %user%");
    expect(own.text(shown)).toBe(shown);
    expect(own.reveal(shown)).toBe("Name's mail a@b.cd, email");
    expect(own.reveal("%other% costs $20, $name")).toBe("%other% costs $20, Name");
    expect(own.named("$email")).toBe("email");
    expect(own.named("$email x")).toBeUndefined();
  });

  it("says where a value stands, also when it is spread out", () => {
    expect(mask.spans("a 4242 4242 4242 4242 b $card")).toEqual([{ start: 2, end: 21 }]);
  });

  it("writes names another mask put in its own way", () => {
    const variables = { email: "ada@example.com" };
    expect(new ValueMask(variables).text("Hi %email%, %other%")).toBe("Hi $email, %other%");
    const percent = new ValueMask(variables, (name) => `%${name}%`);
    expect(percent.text("Hi %email%")).toBe("Hi %email%");
  });
});
