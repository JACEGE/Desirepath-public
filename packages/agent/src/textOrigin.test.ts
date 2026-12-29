import { describe, expect, it } from "vitest";
import { textOrigin } from "./textOrigin.js";

describe("textOrigin", () => {
  it.each([
    ["Smith, John", "Register John Smith"],
    ["Price low to high", "Sort by price (low to high)"],
    ["1250", "Transfer 1,250 euros"],
    ["1250", "Überweise 1.250 Euro"],
    ["01761234567", "Call 0176 / 123-45 67"],
    ["DE89370400440532013000", "Pay to DE89 3704 0044 0532 0130 00"],
    ["2026-12-24", "Book a table for 24 December 2026"],
    ["24.12.2026", "Réserve une table le 24 décembre 2026"],
    ["3/5/2027", "Book 05.03.2027"],
    ["5 March 2027", "Book 05.03.2027"],
    ["12/24", "Book a table for 24 December"],
    ["東京", "東京までの切符を買う"],
    ["", "Leave the message empty"],
  ])("%s says what the task says: %s", (text, task) => {
    expect(textOrigin(text, task)).toBe("task");
  });

  it.each([
    ["All the best", "Write a friendly message"],
    ["Medium", "Order a shirt in M"],
    ["December", "Pick the month of the 24.12."],
  ])("%s are the planner's own words for: %s", (text, task) => {
    expect(textOrigin(text, task)).toBe("words");
  });

  it.each([
    ["2026-12-30", "Book a table for tomorrow"],
    ["4711", "Type the code shown on the page"],
    ["41", "Book room 4, 1 night"],
    ["5", "Enter how many rooms there may be in May"],
    ["8", "Rate the 2 posts from 3 days ago"],
    ["12/24/2027", "Book a table for 24 December 2026"],
    ["Order 4711 is late", "Complain about the last order"],
  ])("%s holds a number that is not from the task: %s", (text, task) => {
    expect(textOrigin(text, task)).toBe("number");
  });
});
