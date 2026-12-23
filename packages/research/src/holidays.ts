/** Dates are "YYYY-MM-DD" strings, computed in UTC so no time zone can shift them. */
export type IsoDate = string;

/**
 * Public holidays in Baden-Wuerttemberg from 2026-12-24 to 2027-01-06, plus Dec 24 and 31: not legal
 * holidays, but parcel delivery on them is unreliable, so no delivery is counted on them.
 */
const NO_DELIVERY = new Set([
  "2026-12-24",
  "2026-12-25",
  "2026-12-26",
  "2026-12-31",
  "2027-01-01",
  "2027-01-06",
]);

export function addDays(date: IsoDate, days: number): IsoDate {
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

/** Monday to Friday without the days above. Saturdays are not counted (errs on the late side). */
export function isWorkingDay(date: IsoDate): boolean {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return weekday !== 0 && weekday !== 6 && !NO_DELIVERY.has(date);
}

export function addWorkingDays(start: IsoDate, days: number): IsoDate {
  let date = start;
  for (let left = days; left > 0;) {
    date = addDays(date, 1);
    if (isWorkingDay(date)) left -= 1;
  }
  return date;
}
