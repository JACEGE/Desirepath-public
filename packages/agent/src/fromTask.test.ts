import { describe, expect, it } from "vitest";
import { isFromTask } from "./fromTask.js";

describe("isFromTask", () => {
  it.each([
    ["ada lovelace", "Search for Ada Lovelace"],
    ["Price (low to high)", "Sort by price, low to high"],
    ["1250", "Transfer 1,250 euros"],
    ["1250", "Überweise 1.250 Euro"],
    ["01761234567", "Call 0176 / 123-45 67"],
    ["DE89370400440532013000", "Pay to DE89 3704 0044 0532 0130 00"],
    ["2026-12-24", "Book a table for 24 December 2026"],
    ["12/24/2026", "Book a table for 24.12.2026"],
    ["24.12.2026", "Réserve une table le 24 décembre 2026"],
    ["3/5/2027", "Book 05.03.2027"],
    ["5 March 2027", "Book 05.03.2027"],
    ["東京", "東京までの切符を買う"],
  ])("%s says what the task says: %s", (text, task) => {
    expect(isFromTask(text, task)).toBe(true);
  });

  it.each([
    ["All the best", "Write a friendly message"],
    ["Medium", "Order a shirt in M"],
    ["Table 4", "Reserve a table for 4 people near the window"],
    ["4", "Book a table for 14 May"],
    ["5 March 2027", "Book a table for 5 people in March 2027 on the first free Friday"],
    ["2027-05-02", "Book the cheapest day in May 2027 to fly to Rome for 2 adults"],
    ["2 pm", "Buy 2 seats for the first show after 1 pm"],
    ["1250", "Reserve rooms 12, 50 and 51"],
    ["Lovelace, Ada", "Register Ada Lovelace"],
    ["Wednesday", "Book a table for tomorrow"],
    ["2026-12-30", "Book a table for tomorrow"],
    ["12/24/2027", "Book a table for 24 December 2026"],
    ["4711", "Type the code shown on the page"],
    ["5", "Enter how many rooms there may be in May"],
    ["41", "Book room 4, 1 night"],
    ["Order 4711 is late", "Complain about the last order"],
    ["9:30", "Set the alarm 30 minutes before the next train"],
    ["9:30", "Be there 30 minutes before the train at 9"],
    ["-5", "Correct the stock by at most 5"],
    ["$", "Choose the currency of the open invoice"],
    ["۱۴۰۵/۱۰/۱۰", "یک میز برای فردا رزرو کن"],
    ["٤٧١١", "اكتب رمز اليوم"],
    ["", "Leave the message empty"],
  ])("%s does not come from the task: %s", (text, task) => {
    expect(isFromTask(text, task)).toBe(false);
  });
});
