import { describe, expect, it } from "vitest";
import { toFieldValue } from "./fieldValue.js";

describe("toFieldValue", () => {
  for (const [type, written, value] of [
    ["date", "2027-06-12", "2027-06-12"],
    ["date", "2027/6/2", "2027-06-02"],
    ["date", "14.03.2015", "2015-03-14"],
    ["date", "3.4.2027", "2027-04-03"],
    ["date", "14/03/2015", "2015-03-14"],
    ["date", "03/14/2015", "2015-03-14"],
    ["date", "05/05/2027", "2027-05-05"],
    ["date", "12 June 2027", "2027-06-12"],
    ["date", "June 12th, 2027", "2027-06-12"],
    ["date", "Sat, 12-Jun-2027", "2027-06-12"],
    ["date", "1st of Sept 2027", "2027-09-01"],
    ["date", "12. Juni 2027", "2027-06-12"],
    ["date", "3. März 2027", "2027-03-03"],
    ["datetime-local", "2027-06-12T14:30", "2027-06-12T14:30"],
    ["datetime-local", "12 June 2027, 2:30 pm", "2027-06-12T14:30"],
    ["datetime-local", "12.06.2027 um 14 Uhr", "2027-06-12T14:00"],
    ["time", "9:05", "09:05"],
    ["time", "12:15 am", "00:15"],
    ["time", "2 p.m.", "14:00"],
    ["month", "June 2027", "2027-06"],
    ["month", "06/2027", "2027-06"],
    ["month", "2027-6", "2027-06"],
    ["week", "week 24 2027", "2027-W24"],
    ["week", "2027-W5", "2027-W05"],
    ["color", "#FA0", "#ffaa00"],
    ["number", " 12 ", "12"],
    ["date", "", ""],
  ] as const) {
    it(`${type}: ${written}`, () => expect(toFieldValue(type, written)).toEqual({ value }));
  }

  for (const [type, written, why] of [
    ["date", "03/04/2027", "ambiguous"],
    ["date", "03-04-2027", "ambiguous"],
    ["datetime-local", "03/04/2027 14:30", "ambiguous"],
    ["date", "31.02.2027", "unreadable"],
    ["date", "12.06.27", "unreadable"],
    ["date", "next Friday", "unreadable"],
    ["date", "12 Ju 2027", "unreadable"],
    ["datetime-local", "12 June 2027", "unreadable"],
    ["time", "14", "unreadable"],
    ["time", "25:00", "unreadable"],
    ["week", "2027-W60", "unreadable"],
    ["month", "13/2027", "unreadable"],
    ["color", "reddish", "unreadable"],
  ] as const) {
    it(`${type}: ${written} is ${why}`, () => expect(toFieldValue(type, written)).toBe(why));
  }
});
