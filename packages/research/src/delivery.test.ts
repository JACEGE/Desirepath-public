import { describe, expect, it } from "vitest";
import { latestDeliveryDate } from "./delivery.js";
import { addWorkingDays, isWorkingDay } from "./holidays.js";

const TODAY = "2026-12-23";

describe("working days", () => {
  it("skips weekends and the holidays around new year", () => {
    expect(["2026-12-24", "2026-12-26", "2027-01-01", "2027-01-06"].map(isWorkingDay)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    // Wed 23: the next ones are Mon 28, Tue 29, Wed 30, then Mon Jan 4.
    expect(addWorkingDays(TODAY, 3)).toBe("2026-12-30");
    expect(addWorkingDays(TODAY, 4)).toBe("2027-01-04");
  });
});

describe("latestDeliveryDate", () => {
  it.each([
    ["1-3 working days", "2026-12-30"],
    ["Lieferzeit 1 bis 3 Werktage", "2026-12-30"],
    ["Delivery in 4 days", "2027-01-04"],
    ["2 Wochen", "2027-01-13"],
    ["Lieferung Mo, 28.12. – Mi, 30.12.", "2026-12-30"],
    ["Zustellung bis 2. Januar", "2027-01-02"],
    ["Arrives Dec 30 - Jan 5", "2027-01-05"],
    ["Get it by 30 December 2026", "2026-12-30"],
  ])("reads %s", (text, date) => {
    expect(latestDeliveryDate(text, TODAY)).toBe(date);
  });

  it("gives no date when the text promises none", () => {
    expect(latestDeliveryDate("ships soon", TODAY)).toBeNull();
    expect(latestDeliveryDate("Lieferzeit auf Anfrage", TODAY)).toBeNull();
  });
});
